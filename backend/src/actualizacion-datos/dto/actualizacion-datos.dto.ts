import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsEmail,
  Matches,
  IsIn,
  IsInt,
  Min,
  IsBoolean,
  Equals,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Type, Transform } from 'class-transformer';

export class IdentificarColegiadoDto {
  @IsString({ message: 'El número de CIP es obligatorio' })
  @IsNotEmpty({ message: 'Debe ingresar su número de CIP' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @Matches(/^\d{3,10}$/, { message: 'El número de CIP debe contener entre 3 y 10 dígitos numéricos' })
  cip: string;

  @IsString({ message: 'El número de DNI es obligatorio' })
  @IsNotEmpty({ message: 'Debe ingresar su número de DNI' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @Matches(/^\d{8}$/, { message: 'El DNI debe contener exactamente 8 dígitos numéricos' })
  dni: string;

  @IsString({ message: 'El identificador de CAPTCHA es obligatorio' })
  @IsNotEmpty({ message: 'Debe cargar un código de seguridad (CAPTCHA) válido' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  captchaId: string;

  @IsString({ message: 'El código de seguridad es obligatorio' })
  @IsNotEmpty({ message: 'Debe ingresar el código de seguridad (CAPTCHA)' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @Matches(/^[0-9A-Z]{4,8}$/, { message: 'El código de seguridad debe tener entre 4 y 8 caracteres' })
  captchaCode: string;
}

export class EnviarCodigoAuthDto {
  @IsString()
  @IsNotEmpty({ message: 'El token de sesión es obligatorio' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  sessionToken: string;
}

export class ValidarCodigoCorreoDto {
  @IsString()
  @IsNotEmpty({ message: 'El token de sesión es obligatorio' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  sessionToken: string;

  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @Matches(/^\d{6}$/, { message: 'El código de verificación debe contener exactamente 6 dígitos numéricos' })
  codigoOtp: string;
}

export class ResponderPreguntaDto {
  @IsString()
  @IsNotEmpty({ message: 'El token de sesión es obligatorio' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  sessionToken: string;

  @IsString({ message: 'La respuesta debe ser texto' })
  @IsNotEmpty({ message: 'Debe seleccionar una respuesta para continuar' })
  @MaxLength(300)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  respuesta: string;
}

export class SolicitarActualizacionDto {
  @IsString()
  @IsNotEmpty({ message: 'El token de sesión es obligatorio' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  sessionToken: string;

  @IsEmail({}, { message: 'El correo electrónico no tiene un formato válido' })
  @MaxLength(100, { message: 'El correo electrónico no puede exceder los 100 caracteres' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  email: string;

  @IsString()
  @Matches(/^\+?[0-9\s-]{6,20}$/, {
    message: 'El celular debe contener entre 6 y 15 dígitos con o sin código de país (+XX)',
  })
  celular: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  fechaNacimiento?: string;

  @IsOptional()
  @IsIn(['M', 'F', 'MASCULINO', 'FEMENINO', 'Masc', 'Fem', ''], {
    message: 'El sexo debe ser M (Masculino) o F (Femenino)',
  })
  sexo?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  direccion?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  departamento?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  provincia?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  distrito?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  referencia?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  estadoCivil?: string;

  @IsBoolean({ message: 'Debe aceptar la Declaración Jurada y el Aviso de Privacidad' })
  @Equals(true, {
    message: 'Es obligatorio aceptar la Declaración Jurada y confirmar la lectura de la Cláusula Informativa (Ley N.º 29733)',
  })
  aceptoTerminos: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  terminosVersion?: string;

  @IsOptional()
  @IsBoolean()
  consienteComunicacionesOpcionales?: boolean;

  @IsOptional()
  @IsBoolean()
  sinAccesoCorreoAnterior?: boolean;
}

export class ConfirmarOtpDto {
  @IsString()
  @IsNotEmpty({ message: 'El token de sesión es obligatorio' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  sessionToken: string;

  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @Matches(/^\d{6}$/, { message: 'El código de verificación (OTP) debe contener exactamente 6 dígitos numéricos' })
  codigoOtp: string;
}

export class ReenviarOtpDto {
  @IsString()
  @IsNotEmpty({ message: 'El token de sesión es obligatorio' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  sessionToken: string;
}

export class ResolverRevisionDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  observacion?: string;
}

export class DesbloquearCipDto {
  @IsString()
  @IsNotEmpty({ message: 'Debe indicar el motivo del desbloqueo administrativo' })
  @MinLength(10, { message: 'El motivo del desbloqueo debe tener al menos 10 caracteres' })
  @MaxLength(300)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  motivo: string;

  @IsOptional()
  @IsBoolean()
  liberarCooldownEdicion?: boolean;
}

export class EditarColegiadoAdminDto {
  @IsEmail({}, { message: 'El correo electrónico no tiene un formato válido' })
  @IsNotEmpty({ message: 'El correo electrónico es obligatorio' })
  @MaxLength(150)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  email: string;

  @IsString()
  @IsNotEmpty({ message: 'El número de celular es obligatorio' })
  @MaxLength(30)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  celular: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  fechaNacimiento?: string;

  @IsOptional()
  @IsIn(['M', 'F', '1', '2', ''], { message: 'El sexo debe ser M (Masculino) o F (Femenino)' })
  sexo?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  direccion?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  referencia?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  departamento?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  provincia?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  distrito?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  estadoCivil?: string;

  @IsString()
  @IsNotEmpty({ message: 'Debe indicar el motivo de la modificación administrativa' })
  @MinLength(10, { message: 'El motivo de la modificación debe tener al menos 10 caracteres' })
  @MaxLength(300)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  motivo: string;

  @IsOptional()
  @IsBoolean()
  desbloquearAlGuardar?: boolean;

  @IsOptional()
  @IsBoolean()
  notificarCorreo?: boolean;
}

export class GuardarPoliticaPrivacidadDto {
  @IsString()
  @IsNotEmpty({ message: 'La versión de la política es obligatoria (ej. LPDP-2026-v2)' })
  @MaxLength(50)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  version: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  titulo: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(250)
  titularBanco: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  domicilioTitular: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  codigoRnpdp?: string | null;

  @IsString()
  @IsNotEmpty()
  finalidadesNecesarias: string;

  @IsString()
  @IsNotEmpty()
  finalidadesOpcionales: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  destinatariosTransferencias?: string | null;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  plazoConservacion: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  infoDecisionesAutomatizadas: string;

  @IsEmail({}, { message: 'El correo del canal ARCO debe ser un email válido' })
  @MaxLength(255)
  canalArcoEmail: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  canalArcoPresencial: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  urlPoliticaPrivacidad?: string | null;

  @IsString()
  @IsNotEmpty()
  textoDeclaracionJurada: string;

  @IsOptional()
  @IsBoolean()
  aprobadoLegal?: boolean;
}

export class FiltroActualizacionesDto {
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsString()
  fechaDesde?: string;

  @IsOptional()
  @IsString()
  fechaHasta?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  limit?: number = 25;

  @IsOptional()
  @IsString()
  agrupado?: string;

  @IsOptional()
  @IsIn(['TODAS', 'NO_REQUIERE', 'PENDIENTE', 'APROBADA', 'RECHAZADA'])
  estadoRevision?: string;

  @IsOptional()
  @IsIn(['TODOS', 'BLOQUEADO', 'DESBLOQUEADO'])
  estadoBloqueo?: string;

  @IsOptional()
  @IsString()
  incluirHistorial?: string;
}
