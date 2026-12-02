const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function run() {
  console.log('-> Verificando y ejecutando migración de columnas en DBCIPBeneficios...');
  
  const queries = [
    `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'colegiado_actualizaciones' AND COLUMN_NAME = 'departamento_nuevo')
     BEGIN
       ALTER TABLE colegiado_actualizaciones ADD
         departamento_anterior NVARCHAR(100) NULL,
         departamento_nuevo NVARCHAR(100) NULL,
         provincia_anterior NVARCHAR(100) NULL,
         provincia_nuevo NVARCHAR(100) NULL,
         distrito_anterior NVARCHAR(100) NULL,
         distrito_nuevo NVARCHAR(100) NULL,
         referencia_anterior NVARCHAR(300) NULL,
         referencia_nuevo NVARCHAR(300) NULL;
       PRINT 'Columnas de ubigeo y referencia agregadas.';
     END`,
    `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'colegiado_actualizaciones' AND COLUMN_NAME = 'estado_civil_nuevo')
     BEGIN
       ALTER TABLE colegiado_actualizaciones ADD
         estado_civil_anterior VARCHAR(50) NULL,
         estado_civil_nuevo VARCHAR(50) NULL;
       PRINT 'Columnas de estado civil agregadas.';
     END`,
    `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'fam_solicitud_beneficio' AND COLUMN_NAME = 'otros_documentos')
     BEGIN
       ALTER TABLE fam_solicitud_beneficio ADD otros_documentos NVARCHAR(MAX) NULL;
       PRINT 'Columna otros_documentos agregada en fam_solicitud_beneficio.';
     END`,
    `IF OBJECT_ID('fam_sucesiones_intestadas', 'U') IS NULL
     BEGIN
       CREATE TABLE fam_sucesiones_intestadas (
         id NVARCHAR(36) NOT NULL PRIMARY KEY,
         solicitud_id NVARCHAR(36) NOT NULL UNIQUE REFERENCES fam_solicitud_beneficio(id) ON DELETE CASCADE,
         colegiado_id VARCHAR(50) NOT NULL,
         numero_partida_registral VARCHAR(50) NULL,
         notaria_juzgado NVARCHAR(200) NULL,
         fecha_emision_documento DATETIME2 NULL,
         sustento_pdf NVARCHAR(MAX) NOT NULL,
         monto_total DECIMAL(12,2) NOT NULL,
         estado_tramite VARCHAR(30) NOT NULL DEFAULT 'BORRADOR',
         version_actual INT NOT NULL DEFAULT 1,
         observaciones NVARCHAR(1000) NULL,
         registrado_por NVARCHAR(36) NULL,
         created_at DATETIME2 NOT NULL DEFAULT GETDATE(),
         updated_at DATETIME2 NOT NULL DEFAULT GETDATE()
       );
       CREATE INDEX IX_fam_sucesiones_colegiado ON fam_sucesiones_intestadas(colegiado_id);
       CREATE INDEX IX_fam_sucesiones_solicitud ON fam_sucesiones_intestadas(solicitud_id);
       PRINT 'Tabla fam_sucesiones_intestadas creada.';
     END`,
    `IF OBJECT_ID('fam_sucesion_beneficiarios', 'U') IS NULL
     BEGIN
       CREATE TABLE fam_sucesion_beneficiarios (
         id NVARCHAR(36) NOT NULL PRIMARY KEY,
         sucesion_id NVARCHAR(36) NOT NULL REFERENCES fam_sucesiones_intestadas(id) ON DELETE CASCADE,
         beneficiario_id NVARCHAR(36) NULL REFERENCES fam_beneficiarios(id),
         tipo_documento VARCHAR(10) NOT NULL DEFAULT 'DNI',
         numero_documento VARCHAR(20) NOT NULL,
         nombres NVARCHAR(100) NOT NULL,
         apellidos NVARCHAR(100) NOT NULL,
         parentesco VARCHAR(50) NOT NULL,
         porcentaje DECIMAL(5,2) NOT NULL,
         monto DECIMAL(12,2) NOT NULL,
         telefono VARCHAR(30) NULL,
         email VARCHAR(150) NULL,
         declaracion_jurada_pdf NVARCHAR(MAX) NULL,
         orden_pago_pdf NVARCHAR(MAX) NULL,
         orden INT NOT NULL DEFAULT 1,
         created_at DATETIME2 NOT NULL DEFAULT GETDATE(),
         CONSTRAINT UQ_sucesion_documento UNIQUE (sucesion_id, tipo_documento, numero_documento)
       );
       CREATE INDEX IX_sucesion_ben_sucesion ON fam_sucesion_beneficiarios(sucesion_id);
       PRINT 'Tabla fam_sucesion_beneficiarios creada.';
     END`,
    `IF OBJECT_ID('fam_sucesion_versiones', 'U') IS NULL
     BEGIN
       CREATE TABLE fam_sucesion_versiones (
         id NVARCHAR(36) NOT NULL PRIMARY KEY,
         sucesion_id NVARCHAR(36) NOT NULL REFERENCES fam_sucesiones_intestadas(id) ON DELETE CASCADE,
         numero_version INT NOT NULL,
         snapshot_distribucion_json NVARCHAR(MAX) NOT NULL,
         motivo_modificacion NVARCHAR(500) NOT NULL,
         modificado_por NVARCHAR(36) NULL,
         ip_address VARCHAR(45) NULL,
         created_at DATETIME2 NOT NULL DEFAULT GETDATE(),
         CONSTRAINT UQ_sucesion_version UNIQUE (sucesion_id, numero_version)
       );
       CREATE INDEX IX_sucesion_versiones_sucesion ON fam_sucesion_versiones(sucesion_id);
       PRINT 'Tabla fam_sucesion_versiones creada.';
     END`,
    `IF EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'fam_sucesiones_intestadas' AND COLUMN_NAME = 'sustento_pdf' AND IS_NULLABLE = 'NO')
     BEGIN
       ALTER TABLE fam_sucesiones_intestadas ALTER COLUMN sustento_pdf NVARCHAR(MAX) NULL;
       PRINT 'Columna sustento_pdf modificada a NULL.';
     END`,
    `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'fam_sucesiones_intestadas' AND COLUMN_NAME = 'observacion_sin_sucesion')
     BEGIN
       ALTER TABLE fam_sucesiones_intestadas ADD observacion_sin_sucesion NVARCHAR(1000) NULL;
       PRINT 'Columna observacion_sin_sucesion agregada.';
     END`,
    `IF NOT EXISTS (SELECT 1 FROM fam_configuracion WHERE clave = 'montoMinimoFallecimiento')
     BEGIN
       INSERT INTO fam_configuracion (id, clave, valor, grupo, descripcion, activo, created_at, updated_at)
       VALUES (NEWID(), 'montoMinimoFallecimiento', '3000.00', 'FAM_PARAMETROS', 'Monto mínimo normativo total requerido para beneficiarios por fallecimiento (S/)', 1, GETDATE(), GETDATE());
       PRINT 'Configuracion montoMinimoFallecimiento creada.';
     END`,
    `IF NOT EXISTS (SELECT 1 FROM fam_configuracion WHERE clave = 'ALERTA_SALDO_PENDIENTE_ENABLED')
     BEGIN
       INSERT INTO fam_configuracion (id, clave, valor, grupo, descripcion, activo, created_at, updated_at)
       VALUES (NEWID(), 'ALERTA_SALDO_PENDIENTE_ENABLED', 'true', 'FEATURE_FLAGS', 'Activa o desactiva la alerta no bloqueante de saldo pendiente al guardar expedientes', 1, GETDATE(), GETDATE());
       PRINT 'Feature flag ALERTA_SALDO_PENDIENTE_ENABLED creado.';
     END`,
    `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'fam_solicitud_beneficio' AND COLUMN_NAME = 'monto_total_asignado')
     BEGIN
       ALTER TABLE fam_solicitud_beneficio ADD monto_total_asignado DECIMAL(12, 2) NULL;
       PRINT 'Columna monto_total_asignado agregada en fam_solicitud_beneficio.';
     END`,
    `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'fam_solicitud_beneficio' AND COLUMN_NAME = 'saldo_pendiente')
     BEGIN
       ALTER TABLE fam_solicitud_beneficio ADD saldo_pendiente DECIMAL(12, 2) NULL DEFAULT 0.00;
       PRINT 'Columna saldo_pendiente agregada en fam_solicitud_beneficio.';
     END`,
    `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'fam_solicitud_beneficio' AND COLUMN_NAME = 'tiene_saldo_pendiente')
     BEGIN
       ALTER TABLE fam_solicitud_beneficio ADD tiene_saldo_pendiente BIT NOT NULL DEFAULT 0;
       PRINT 'Columna tiene_saldo_pendiente agregada en fam_solicitud_beneficio.';
     END`,
    `IF OBJECT_ID('expediente_beneficiario_audit', 'U') IS NULL
     BEGIN
       CREATE TABLE expediente_beneficiario_audit (
         id NVARCHAR(36) NOT NULL PRIMARY KEY,
         expediente_id NVARCHAR(36) NOT NULL,
         accion VARCHAR(50) NOT NULL,
         usuario_id NVARCHAR(36) NOT NULL,
         fecha DATETIME2 NOT NULL DEFAULT GETDATE(),
         monto_faltante DECIMAL(12, 2) NOT NULL DEFAULT 0,
         monto_total DECIMAL(12, 2) NOT NULL DEFAULT 0,
         detalle_json NVARCHAR(MAX) NULL,
         ip_address VARCHAR(45) NULL,
         CONSTRAINT FK_exp_ben_audit_expediente FOREIGN KEY (expediente_id) REFERENCES fam_solicitud_beneficio(id) ON DELETE CASCADE
       );
       CREATE INDEX IX_exp_ben_audit_expediente ON expediente_beneficiario_audit(expediente_id);
       CREATE INDEX IX_exp_ben_audit_fecha ON expediente_beneficiario_audit(fecha);
       PRINT 'Tabla expediente_beneficiario_audit creada.';
     END`,
    `UPDATE fam_solicitud_beneficio
     SET tiene_saldo_pendiente = 0, saldo_pendiente = 0.00, monto_total_asignado = ISNULL(monto_final, monto)
     WHERE tiene_saldo_pendiente IS NULL OR monto_total_asignado IS NULL`,
    `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_fam_solicitud_tiene_saldo' AND object_id = OBJECT_ID('fam_solicitud_beneficio'))
     BEGIN
       CREATE INDEX IX_fam_solicitud_tiene_saldo ON fam_solicitud_beneficio(tiene_saldo_pendiente);
       PRINT 'Indice IX_fam_solicitud_tiene_saldo creado.';
     END`,
    `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'fam_solicitud_beneficio' AND COLUMN_NAME = 'con_carta_poder')
     BEGIN
       ALTER TABLE fam_solicitud_beneficio ADD
         con_carta_poder BIT NOT NULL DEFAULT 0,
         apoderado_nombre NVARCHAR(200) NULL,
         apoderado_dni VARCHAR(20) NULL,
         apoderado_parentesco VARCHAR(50) NULL,
         carta_poder NVARCHAR(MAX) NULL;
       PRINT 'Columnas de Carta Poder (apoderado) agregadas en fam_solicitud_beneficio.';
     END`,
    `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'fam_solicitud_beneficio' AND COLUMN_NAME = 'poder_otorgante_nombre')
     BEGIN
       ALTER TABLE fam_solicitud_beneficio ADD
         poder_otorgante_nombre NVARCHAR(200) NULL,
         poder_otorgante_dni VARCHAR(20) NULL,
         poder_otorgante_parentesco VARCHAR(50) NULL,
         poder_fecha DATETIME2 NULL,
         poder_motivo NVARCHAR(500) NULL,
         poder_cheque_numero VARCHAR(100) NULL;
       PRINT 'Columnas de trazabilidad de Carta Poder agregadas en fam_solicitud_beneficio.';
     END`,
    `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'fam_depositos_beneficiario' AND COLUMN_NAME = 'con_carta_poder')
     BEGIN
       ALTER TABLE fam_depositos_beneficiario ADD
         con_carta_poder BIT NOT NULL DEFAULT 0,
         apoderado_nombre NVARCHAR(200) NULL,
         apoderado_dni VARCHAR(20) NULL,
         apoderado_parentesco VARCHAR(50) NULL,
         poder_motivo NVARCHAR(500) NULL,
         carta_poder_pdf NVARCHAR(MAX) NULL;
       PRINT 'Columnas de Carta Poder agregadas en fam_depositos_beneficiario.';
     END`,
    `UPDATE s
     SET s.fecha_pago = d_real.fecha_pago
     FROM fam_solicitud_beneficio s
     CROSS APPLY (
       SELECT TOP 1 d.fecha_pago
       FROM fam_depositos_beneficiario d
       WHERE d.solicitud_id = s.id
         AND d.fecha_pago IS NOT NULL
         AND CAST(d.fecha_pago AS DATE) <> CAST(s.created_at AS DATE)
       ORDER BY d.fecha_pago DESC
     ) d_real
     WHERE s.fecha_pago IS NULL OR CAST(s.fecha_pago AS DATE) = CAST(s.created_at AS DATE)`,
    `UPDATE s
     SET s.fecha_pago = s.orden_pago_fecha
     FROM fam_solicitud_beneficio s
     WHERE s.orden_pago_fecha IS NOT NULL
       AND CAST(s.orden_pago_fecha AS DATE) <> CAST(s.created_at AS DATE)
       AND (s.fecha_pago IS NULL OR CAST(s.fecha_pago AS DATE) = CAST(s.created_at AS DATE))`,
    `UPDATE d
     SET d.fecha_pago = s.orden_pago_fecha
     FROM fam_depositos_beneficiario d
     INNER JOIN fam_solicitud_beneficio s ON s.id = d.solicitud_id
     WHERE s.orden_pago_fecha IS NOT NULL
       AND CAST(s.orden_pago_fecha AS DATE) <> CAST(s.created_at AS DATE)
       AND (d.fecha_pago IS NULL OR CAST(d.fecha_pago AS DATE) = CAST(s.created_at AS DATE))`,
    `UPDATE s
     SET s.fecha_pago = NULL
     FROM fam_solicitud_beneficio s
     WHERE s.estado <> 'PAGADA'
       AND s.orden_pago_fecha IS NULL
       AND s.fecha_pago IS NOT NULL
       AND CAST(s.fecha_pago AS DATE) = CAST(s.created_at AS DATE)
       AND NOT EXISTS (SELECT 1 FROM fam_depositos_beneficiario d WHERE d.solicitud_id = s.id)`,
    `IF OBJECT_ID('roles', 'U') IS NULL
     BEGIN
       CREATE TABLE roles (
         id VARCHAR(50) PRIMARY KEY,
         nombre VARCHAR(100) NOT NULL,
         descripcion NVARCHAR(500) NULL,
         modulos NVARCHAR(MAX) NOT NULL DEFAULT '[]',
         activo BIT NOT NULL DEFAULT 1,
         created_at DATETIME2 NOT NULL DEFAULT GETDATE(),
         updated_at DATETIME2 NOT NULL DEFAULT GETDATE()
       );
     END`,
    `IF NOT EXISTS (SELECT 1 FROM roles WHERE id = 'ADMINISTRADOR')
       INSERT INTO roles (id, nombre, descripcion, modulos, activo) VALUES ('ADMINISTRADOR', 'Administrador General', 'Acceso total y configuración integral de todos los módulos del sistema', '["dashboard","colegiados","actualizacion-datos","beneficios","pagos","caja","tesoreria","fam","reportes","configuraciones","auditoria","usuarios"]', 1);
     ELSE
       UPDATE roles SET nombre = 'Administrador General', descripcion = 'Acceso total y configuración integral de todos los módulos del sistema', modulos = '["dashboard","colegiados","actualizacion-datos","beneficios","pagos","caja","tesoreria","fam","reportes","configuraciones","auditoria","usuarios"]' WHERE id = 'ADMINISTRADOR'`,
    `IF NOT EXISTS (SELECT 1 FROM roles WHERE id = 'OPERADOR_FAM')
       INSERT INTO roles (id, nombre, descripcion, modulos, activo) VALUES ('OPERADOR_FAM', 'Operador FAM', 'Área FAM: Registro y seguimiento de beneficiarios, subsidios y expedientes', '["dashboard","colegiados","fam","beneficios","reportes"]', 1);
     ELSE
       UPDATE roles SET nombre = 'Operador FAM', descripcion = 'Área FAM: Registro y seguimiento de beneficiarios, subsidios y expedientes', modulos = '["dashboard","colegiados","fam","beneficios","reportes"]' WHERE id = 'OPERADOR_FAM'`,
    `IF NOT EXISTS (SELECT 1 FROM roles WHERE id = 'SUPERVISOR_FAM')
       INSERT INTO roles (id, nombre, descripcion, modulos, activo) VALUES ('SUPERVISOR_FAM', 'Supervisor / Jefatura FAM', 'Jefatura FAM: Aprobación, fiscalización, configuración SLA y reportes de expedientes', '["dashboard","colegiados","fam","beneficios","pagos","reportes","configuraciones"]', 1);
     ELSE
       UPDATE roles SET nombre = 'Supervisor / Jefatura FAM', descripcion = 'Jefatura FAM: Aprobación, fiscalización, configuración SLA y reportes de expedientes', modulos = '["dashboard","colegiados","fam","beneficios","pagos","reportes","configuraciones"]' WHERE id = 'SUPERVISOR_FAM'`,
    `IF NOT EXISTS (SELECT 1 FROM roles WHERE id = 'CAJERO')
       INSERT INTO roles (id, nombre, descripcion, modulos, activo) VALUES ('CAJERO', 'Cajero / Cobranzas', 'Área de Caja: Cobro de aportaciones ordinarias, IEPI, derechos y consulta de pagos', '["dashboard","colegiados","caja","pagos"]', 1);
     ELSE
       UPDATE roles SET nombre = 'Cajero / Cobranzas', descripcion = 'Área de Caja: Cobro de aportaciones ordinarias, IEPI, derechos y consulta de pagos', modulos = '["dashboard","colegiados","caja","pagos"]' WHERE id = 'CAJERO'`,
    `IF NOT EXISTS (SELECT 1 FROM roles WHERE id = 'TESORERIA')
       INSERT INTO roles (id, nombre, descripcion, modulos, activo) VALUES ('TESORERIA', 'Tesorería y Finanzas', 'Área de Tesorería: Fraccionamiento de deudas, convenios de pago y control financiero', '["dashboard","colegiados","tesoreria","caja","pagos","reportes"]', 1);
     ELSE
       UPDATE roles SET nombre = 'Tesorería y Finanzas', descripcion = 'Área de Tesorería: Fraccionamiento de deudas, convenios de pago y control financiero', modulos = '["dashboard","colegiados","tesoreria","caja","pagos","reportes"]' WHERE id = 'TESORERIA'`,
    `IF NOT EXISTS (SELECT 1 FROM roles WHERE id = 'MESA_PARTES')
       INSERT INTO roles (id, nombre, descripcion, modulos, activo) VALUES ('MESA_PARTES', 'Atención al Colegiado / Mesa de Partes', 'Atención: Recepción de solicitudes, actualización de datos y verificación de habilidad', '["dashboard","colegiados","actualizacion-datos","reportes"]', 1);
     ELSE
       UPDATE roles SET nombre = 'Atención al Colegiado / Mesa de Partes', descripcion = 'Atención: Recepción de solicitudes, actualización de datos y verificación de habilidad', modulos = '["dashboard","colegiados","actualizacion-datos","reportes"]' WHERE id = 'MESA_PARTES'`,
    `IF NOT EXISTS (SELECT 1 FROM roles WHERE id = 'AUDITOR')
       INSERT INTO roles (id, nombre, descripcion, modulos, activo) VALUES ('AUDITOR', 'Auditoría y Control Interno', 'Control Interno: Supervisión de trazabilidad, logs inmutables y reportes globales', '["dashboard","colegiados","beneficios","pagos","reportes","auditoria"]', 1);
     ELSE
       UPDATE roles SET nombre = 'Auditoría y Control Interno', descripcion = 'Control Interno: Supervisión de trazabilidad, logs inmutables y reportes globales', modulos = '["dashboard","colegiados","beneficios","pagos","reportes","auditoria"]' WHERE id = 'AUDITOR'`,
    `IF NOT EXISTS (SELECT 1 FROM roles WHERE id = 'DIRECTORIO')
       INSERT INTO roles (id, nombre, descripcion, modulos, activo) VALUES ('DIRECTORIO', 'Decanato y Junta Directiva', 'Alta Dirección: Consulta ejecutiva de indicadores, recaudación, estados y padrón', '["dashboard","colegiados","fam","caja","tesoreria","reportes","auditoria"]', 1);
     ELSE
       UPDATE roles SET nombre = 'Decanato y Junta Directiva', descripcion = 'Alta Dirección: Consulta ejecutiva de indicadores, recaudación, estados y padrón', modulos = '["dashboard","colegiados","fam","caja","tesoreria","reportes","auditoria"]' WHERE id = 'DIRECTORIO'`,
    `IF NOT EXISTS (SELECT 1 FROM roles WHERE id = 'SOPORTE_TI')
       INSERT INTO roles (id, nombre, descripcion, modulos, activo) VALUES ('SOPORTE_TI', 'Soporte y Sistemas TI', 'Área de TI: Administración técnica de usuarios, roles, configuraciones y auditoría', '["dashboard","configuraciones","auditoria","usuarios"]', 1);
     ELSE
       UPDATE roles SET nombre = 'Soporte y Sistemas TI', descripcion = 'Área de TI: Administración técnica de usuarios, roles, configuraciones y auditoría', modulos = '["dashboard","configuraciones","auditoria","usuarios"]' WHERE id = 'SOPORTE_TI'`,
    `IF NOT EXISTS (SELECT 1 FROM roles WHERE id = 'OPERADOR_PAGOS')
       INSERT INTO roles (id, nombre, descripcion, modulos, activo) VALUES ('OPERADOR_PAGOS', 'Operador de Pagos y Beneficios', 'Área de Pagos: Gestión operativa de pagos, órdenes de desembolso y beneficios', '["dashboard","colegiados","beneficios","pagos","caja","fam"]', 1);
     ELSE
       UPDATE roles SET nombre = 'Operador de Pagos y Beneficios', descripcion = 'Área de Pagos: Gestión operativa de pagos, órdenes de desembolso y beneficios', modulos = '["dashboard","colegiados","beneficios","pagos","caja","fam"]' WHERE id = 'OPERADOR_PAGOS'`,
    `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'usuarios' AND COLUMN_NAME = 'debe_cambiar_password')
     BEGIN
       ALTER TABLE usuarios ADD debe_cambiar_password BIT NOT NULL CONSTRAINT DF_usuarios_debe_cambiar_pass DEFAULT 0;
     END`,
    `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'usuarios' AND COLUMN_NAME = 'reset_password_token')
     BEGIN
       ALTER TABLE usuarios ADD reset_password_token VARCHAR(255) NULL;
     END`,
    `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'usuarios' AND COLUMN_NAME = 'reset_password_expires')
     BEGIN
       ALTER TABLE usuarios ADD reset_password_expires DATETIME2 NULL;
     END`,
    `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'usuarios' AND COLUMN_NAME = 'supervisor_id')
     BEGIN
       ALTER TABLE usuarios ADD supervisor_id UNIQUEIDENTIFIER NULL;
     END
     ELSE
     BEGIN
       IF EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'usuarios' AND COLUMN_NAME = 'supervisor_id' AND DATA_TYPE <> 'uniqueidentifier')
       BEGIN
         ALTER TABLE usuarios ALTER COLUMN supervisor_id UNIQUEIDENTIFIER NULL;
       END
     END`,
    `IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'FK_usuarios_supervisor')
     BEGIN
       ALTER TABLE usuarios ADD CONSTRAINT FK_usuarios_supervisor FOREIGN KEY (supervisor_id) REFERENCES usuarios(id);
     END`,
    // =========================================================================
    // 035 + 036: Blindaje Actualización de Datos, Ley N.º 29733 y Doble Capa
    // =========================================================================
    `IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('actualizacion_captcha_retos') AND type = 'U')
     BEGIN
       CREATE TABLE actualizacion_captcha_retos (
         id INT IDENTITY(1,1) NOT NULL,
         reto_id VARCHAR(64) NOT NULL,
         codigo_hash VARCHAR(64) NOT NULL,
         usado BIT NOT NULL CONSTRAINT DF_act_captcha_usado DEFAULT 0,
         expires_at DATETIME2 NOT NULL,
         ip_address VARCHAR(45) NULL,
         created_at DATETIME2 NOT NULL CONSTRAINT DF_act_captcha_created DEFAULT SYSDATETIME(),
         updated_at DATETIME2 NOT NULL CONSTRAINT DF_act_captcha_updated DEFAULT SYSDATETIME(),
         CONSTRAINT PK_actualizacion_captcha_retos PRIMARY KEY CLUSTERED (id),
         CONSTRAINT UQ_actualizacion_captcha_reto_id UNIQUE (reto_id)
       );
       CREATE INDEX IX_actualizacion_captcha_expires ON actualizacion_captcha_retos(expires_at);
     END`,
    `IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('actualizacion_sesiones') AND type = 'U')
     BEGIN
       CREATE TABLE actualizacion_sesiones (
         id INT IDENTITY(1,1) NOT NULL,
         token_hash VARCHAR(64) NOT NULL,
         canal_auth VARCHAR(15) NOT NULL CONSTRAINT DF_act_ses_canal DEFAULT 'EMAIL',
         identificador_hash VARCHAR(64) NULL,
         colegiado_id VARCHAR(50) NULL,
         cip VARCHAR(50) NULL,
         dni_hash VARCHAR(64) NULL,
         estado VARCHAR(50) NOT NULL CONSTRAINT DF_act_ses_estado DEFAULT 'PREGUNTAS_PENDIENTES',
         preguntas_json NVARCHAR(MAX) NULL,
         pregunta_actual_idx INT NOT NULL CONSTRAINT DF_act_ses_preg_idx DEFAULT 0,
         recargas_usadas INT NOT NULL CONSTRAINT DF_act_ses_recargas DEFAULT 0,
         intentos_preguntas INT NOT NULL CONSTRAINT DF_act_ses_intentos DEFAULT 0,
         otp_hash VARCHAR(64) NULL,
         otp_destino VARCHAR(255) NULL,
         otp_intentos INT NOT NULL CONSTRAINT DF_act_ses_otp_int DEFAULT 0,
         otp_reenvios INT NOT NULL CONSTRAINT DF_act_ses_otp_reenv DEFAULT 0,
         otp_enviado_at DATETIME2 NULL,
         otp_expira_en DATETIME2 NULL,
         payload_pendiente_json NVARCHAR(MAX) NULL,
         expires_at DATETIME2 NOT NULL,
         ip_address VARCHAR(45) NULL,
         user_agent VARCHAR(500) NULL,
         created_at DATETIME2 NOT NULL CONSTRAINT DF_act_ses_created DEFAULT SYSDATETIME(),
         updated_at DATETIME2 NOT NULL CONSTRAINT DF_act_ses_updated DEFAULT SYSDATETIME(),
         CONSTRAINT PK_actualizacion_sesiones PRIMARY KEY CLUSTERED (id),
         CONSTRAINT UQ_actualizacion_sesiones_token_hash UNIQUE (token_hash)
       );
       CREATE INDEX IX_actualizacion_sesiones_cip ON actualizacion_sesiones(cip);
       CREATE INDEX IX_actualizacion_sesiones_estado ON actualizacion_sesiones(estado);
       CREATE INDEX IX_actualizacion_sesiones_expires ON actualizacion_sesiones(expires_at);
       CREATE INDEX IX_actualizacion_sesiones_identificador ON actualizacion_sesiones(identificador_hash);
     END`,
    `IF EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('actualizacion_sesiones') AND type = 'U')
     BEGIN
       IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'actualizacion_sesiones' AND COLUMN_NAME = 'canal_auth')
       BEGIN
         ALTER TABLE actualizacion_sesiones ADD
           canal_auth VARCHAR(15) NOT NULL CONSTRAINT DF_act_ses_canal DEFAULT 'EMAIL',
           identificador_hash VARCHAR(64) NULL,
           pregunta_actual_idx INT NOT NULL CONSTRAINT DF_act_ses_preg_idx DEFAULT 0;
       END
       ALTER TABLE actualizacion_sesiones ALTER COLUMN colegiado_id VARCHAR(50) NULL;
       ALTER TABLE actualizacion_sesiones ALTER COLUMN cip VARCHAR(50) NULL;
       ALTER TABLE actualizacion_sesiones ALTER COLUMN dni_hash VARCHAR(64) NULL;
       ALTER TABLE actualizacion_sesiones ALTER COLUMN estado VARCHAR(50) NOT NULL;
       IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_actualizacion_sesiones_identificador' AND object_id = OBJECT_ID('actualizacion_sesiones'))
         CREATE INDEX IX_actualizacion_sesiones_identificador ON actualizacion_sesiones(identificador_hash);
     END`,
    `IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('actualizacion_politicas_privacidad') AND type = 'U')
     BEGIN
       CREATE TABLE actualizacion_politicas_privacidad (
         id INT IDENTITY(1,1) NOT NULL,
         version VARCHAR(50) NOT NULL,
         titulo NVARCHAR(200) NOT NULL,
         titular_banco NVARCHAR(250) NOT NULL,
         domicilio_titular NVARCHAR(300) NOT NULL,
         codigo_rnpdp VARCHAR(100) NULL,
         finalidades_necesarias NVARCHAR(MAX) NOT NULL,
         finalidades_opcionales NVARCHAR(MAX) NOT NULL,
         destinatarios_transferencias NVARCHAR(1000) NULL,
         plazo_conservacion NVARCHAR(500) NOT NULL,
         info_decisiones_automatizadas NVARCHAR(500) NOT NULL,
         canal_arco_email VARCHAR(255) NOT NULL,
         canal_arco_presencial NVARCHAR(300) NOT NULL,
         url_politica_privacidad NVARCHAR(500) NULL,
         texto_declaracion_jurada NVARCHAR(MAX) NOT NULL,
         texto_hash VARCHAR(64) NOT NULL,
         aprobado_legal BIT NOT NULL CONSTRAINT DF_act_pol_aprob DEFAULT 0,
         activo BIT NOT NULL CONSTRAINT DF_act_pol_activo DEFAULT 1,
         actualizado_por NVARCHAR(36) NULL,
         created_at DATETIME2 NOT NULL CONSTRAINT DF_act_pol_created DEFAULT SYSDATETIME(),
         updated_at DATETIME2 NOT NULL CONSTRAINT DF_act_pol_updated DEFAULT SYSDATETIME(),
         CONSTRAINT PK_actualizacion_politicas_privacidad PRIMARY KEY CLUSTERED (id),
         CONSTRAINT UQ_actualizacion_politicas_version UNIQUE (version)
       );
       CREATE INDEX IX_actualizacion_politicas_activo ON actualizacion_politicas_privacidad(activo);
     END`,
    `IF NOT EXISTS (SELECT 1 FROM actualizacion_politicas_privacidad WHERE version = 'LPDP-2026-v1')
     BEGIN
       INSERT INTO actualizacion_politicas_privacidad (
         version, titulo, titular_banco, domicilio_titular, codigo_rnpdp,
         finalidades_necesarias, finalidades_opcionales, destinatarios_transferencias,
         plazo_conservacion, info_decisiones_automatizadas, canal_arco_email,
         canal_arco_presencial, url_politica_privacidad, texto_declaracion_jurada,
         texto_hash, aprobado_legal, activo
       ) VALUES (
         'LPDP-2026-v1',
         N'Cláusula Informativa de Protección de Datos Personales (Ley N.º 29733 y D.S. N.º 016-2024-JUS)',
         N'Colegio de Ingenieros del Perú — Consejo Departamental Cusco',
         N'Urb. Larapa Grande A-1, San Jerónimo, Cusco, Perú (editable desde el panel administrativo)',
         NULL,
         N'Mantener actualizado el padrón oficial de colegiados, emitir constancias y certificados de habilidad, gestionar beneficios institucionales (FAM/ISS), validar la identidad del titular y remitir notificaciones administrativas u operativas vinculadas a la colegiatura. Los campos marcados con (*) son obligatorios para completar la actualización; los demás son facultativos.',
         N'Enviar comunicaciones informativas adicionales sobre cursos, diplomados, congresos institucionales, actividades gremiales y enlaces a canales informativos de su Capítulo Profesional (autorización facultativa y revocable).',
         N'Los datos son tratados por el CIP Consejo Departamental Cusco y, de ser estrictamente necesario para la prestación técnica del servicio (infraestructura de servidores y envío de correos electrónicos), por proveedores que actúan como encargados de tratamiento bajo deber de confidencialidad.',
         N'Los datos personales del padrón colegial y su trazabilidad de cambios se conservarán durante la vigencia de la relación colegial y posteriormente por los plazos exigidos por normativa legal, estatutaria y de auditoría aplicable.',
         N'El tratamiento realizado mediante este portal no adopta decisiones automatizadas basadas en elaboración de perfiles que produzcan efectos jurídicos perjudiciales para el colegiado. Los cambios críticos de filiación o sin acceso al correo previo son revisados por personal autorizado.',
         'mesadepartes@cipcusco.org.pe',
         N'Mesa de Partes del Consejo Departamental Cusco (trámite gratuito de derechos de Acceso, Rectificación, Cancelación, Oposición y Portabilidad)',
         NULL,
         N'Declaro bajo juramento que los datos personales consignados en este formulario son verídicos, vigentes y corresponden a mi persona como colegiado titular, y confirmo haber leído la Cláusula Informativa sobre el tratamiento de mis datos personales conforme a la Ley N.º 29733 y su Reglamento (D.S. N.º 016-2024-JUS).',
         'DRAFT_HASH_PENDIENTE_RECALCULO_SERVICIO',
         0,
         1
       );
     END`,
    `IF EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('colegiado_actualizaciones') AND type = 'U')
     BEGIN
       IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'colegiado_actualizaciones' AND COLUMN_NAME = 'acepto_terminos')
       BEGIN
         ALTER TABLE colegiado_actualizaciones ADD
           acepto_terminos BIT NOT NULL CONSTRAINT DF_col_act_acepto DEFAULT 0,
           terminos_version VARCHAR(50) NULL,
           terminos_hash VARCHAR(64) NULL,
           acepto_terminos_at DATETIME2 NULL,
           consiente_comunicaciones_opcionales BIT NOT NULL CONSTRAINT DF_col_act_com_opc DEFAULT 0;
       END
       IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'colegiado_actualizaciones' AND COLUMN_NAME = 'requiere_revision')
       BEGIN
         ALTER TABLE colegiado_actualizaciones ADD
           requiere_revision BIT NOT NULL CONSTRAINT DF_col_act_req_rev DEFAULT 0,
           motivo_revision VARCHAR(100) NULL,
           estado_revision VARCHAR(30) NOT NULL CONSTRAINT DF_col_act_est_rev DEFAULT 'NO_REQUIERE',
           revisado_por NVARCHAR(36) NULL,
           revisado_at DATETIME2 NULL,
           observacion_revision NVARCHAR(500) NULL,
           otp_verificado BIT NOT NULL CONSTRAINT DF_col_act_otp_ver DEFAULT 0,
           otp_destino VARCHAR(255) NULL,
           alerta_correo_anterior_enviada BIT NOT NULL CONSTRAINT DF_col_act_alerta_prev DEFAULT 0;
       END
       IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_colegiado_actualizaciones_estado_rev' AND object_id = OBJECT_ID('colegiado_actualizaciones'))
         CREATE INDEX IX_colegiado_actualizaciones_estado_rev ON colegiado_actualizaciones(estado_revision);
       IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_colegiado_actualizaciones_cip_created' AND object_id = OBJECT_ID('colegiado_actualizaciones'))
         CREATE INDEX IX_colegiado_actualizaciones_cip_created ON colegiado_actualizaciones(cip, created_at DESC);
     END`,
    `IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('colegiado_seguridad_bloqueos') AND type = 'U')
     BEGIN
       CREATE TABLE colegiado_seguridad_bloqueos (
         id NVARCHAR(36) NOT NULL CONSTRAINT DF_col_seg_bloq_id DEFAULT NEWID(),
         cip VARCHAR(50) NULL,
         identificador_hash VARCHAR(64) NULL,
         dni VARCHAR(20) NULL,
         intentos_fallidos INT NOT NULL CONSTRAINT DF_col_seg_bloq_int DEFAULT 1,
         bloqueado_hasta DATETIME2 NULL,
         ip_address VARCHAR(45) NULL,
         motivo NVARCHAR(200) NULL CONSTRAINT DF_col_seg_bloq_motivo DEFAULT 'EXCESO_INTENTOS_PREGUNTAS',
         activo BIT NOT NULL CONSTRAINT DF_col_seg_bloq_activo DEFAULT 1,
         desbloqueado_at DATETIME2 NULL,
         desbloqueado_por NVARCHAR(36) NULL,
         desbloqueado_motivo NVARCHAR(200) NULL,
         created_at DATETIME2 NOT NULL CONSTRAINT DF_col_seg_bloq_created DEFAULT SYSDATETIME(),
         updated_at DATETIME2 NOT NULL CONSTRAINT DF_col_seg_bloq_updated DEFAULT SYSDATETIME(),
         CONSTRAINT PK_colegiado_seguridad_bloqueos PRIMARY KEY CLUSTERED (id)
       );
       CREATE INDEX IX_colegiado_seguridad_bloqueos_cip ON colegiado_seguridad_bloqueos(cip);
       CREATE INDEX IX_colegiado_seguridad_bloqueos_hasta ON colegiado_seguridad_bloqueos(bloqueado_hasta);
       CREATE INDEX IX_colegiado_seguridad_bloqueos_identificador ON colegiado_seguridad_bloqueos(identificador_hash);
     END
     ELSE
     BEGIN
       IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'colegiado_seguridad_bloqueos' AND COLUMN_NAME = 'activo')
       BEGIN
         ALTER TABLE colegiado_seguridad_bloqueos ADD
           activo BIT NOT NULL CONSTRAINT DF_col_seg_bloq_activo DEFAULT 1,
           desbloqueado_at DATETIME2 NULL,
           desbloqueado_por NVARCHAR(36) NULL,
           desbloqueado_motivo NVARCHAR(200) NULL;
       END
       IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'colegiado_seguridad_bloqueos' AND COLUMN_NAME = 'identificador_hash')
       BEGIN
         ALTER TABLE colegiado_seguridad_bloqueos ADD identificador_hash VARCHAR(64) NULL;
       END
       ALTER TABLE colegiado_seguridad_bloqueos ALTER COLUMN cip VARCHAR(50) NULL;
       IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_colegiado_seguridad_bloqueos_identificador' AND object_id = OBJECT_ID('colegiado_seguridad_bloqueos'))
         CREATE INDEX IX_colegiado_seguridad_bloqueos_identificador ON colegiado_seguridad_bloqueos(identificador_hash);
     END`,
    `IF EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('roles') AND type = 'U')
     BEGIN
       IF NOT EXISTS (SELECT 1 FROM roles WHERE id = 'SISTEMA_PORTAL')
       BEGIN
         INSERT INTO roles (id, nombre, descripcion, modulos, activo)
         VALUES ('SISTEMA_PORTAL', N'Sistema Portal Público', N'Cuenta técnica no interactiva para auditoría del portal de autoservicio de colegiados', '[]', 0);
       END
     END`,
    `IF EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('usuarios') AND type = 'U')
     BEGIN
       IF NOT EXISTS (SELECT 1 FROM usuarios WHERE id = '00000000-0000-0000-0000-000000000001')
          AND NOT EXISTS (SELECT 1 FROM usuarios WHERE username = 'portal_colegiados')
       BEGIN
         DECLARE @rolSistema VARCHAR(50) = CASE
           WHEN EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('roles') AND type = 'U')
                AND EXISTS (SELECT 1 FROM roles WHERE id = 'SISTEMA_PORTAL')
           THEN 'SISTEMA_PORTAL'
           ELSE 'AUDITOR'
         END;
         INSERT INTO usuarios (id, username, email, password_hash, nombre_completo, rol, activo)
         VALUES (
           '00000000-0000-0000-0000-000000000001',
           'portal_colegiados',
           'portal-colegiados@sistema.local',
           '!DISABLED_SYSTEM_ACCOUNT_NO_LOGIN!',
           N'Portal Público de Colegiados (Autoservicio)',
           @rolSistema,
           0
         );
       END
     END`,
    `IF EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('audit_logs') AND type = 'U')
     BEGIN
       IF OBJECT_ID('trg_audit_logs_immutable', 'TR') IS NULL
       BEGIN
         EXEC('
           CREATE TRIGGER trg_audit_logs_immutable
           ON audit_logs
           INSTEAD OF UPDATE, DELETE
           AS
           BEGIN
             SET NOCOUNT ON;
             RAISERROR(''La tabla audit_logs es inmutable: no se permiten operaciones UPDATE ni DELETE.'', 16, 1);
             ROLLBACK TRANSACTION;
           END
         ');
       END
     END`
  ];

  for (const q of queries) {
    await prisma.$executeRawUnsafe(q);
  }
  
  console.log('-> Migración de columnas completada con éxito.');
  await prisma.$disconnect();
}

run().catch((err) => {
  console.error('Error en migración:', err.message);
  process.exit(1);
});
