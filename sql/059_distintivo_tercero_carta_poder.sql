-- ============================================================================
-- 059_distintivo_tercero_carta_poder.sql
-- Agrega soporte para Entrega a Tercero con Carta Poder, documentos adjuntos
-- (Carta Poder, DNI Colegiado, DNI Quien Recoge), código OTP de autorización
-- y código único de verificación pública (/verificar-distintivo).
-- Idempotente.
-- ============================================================================

SET NOCOUNT ON;

IF OBJECT_ID('dbo.distintivo_autorizaciones_tercero', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.distintivo_autorizaciones_tercero (
        id INT IDENTITY(1,1) PRIMARY KEY,
        validacion_id INT NOT NULL,
        campana_id INT NOT NULL,
        colegiado_id VARCHAR(64) NOT NULL,
        cip VARCHAR(30) NOT NULL,
        tercero_dni VARCHAR(15) NOT NULL,
        tercero_nombre_completo NVARCHAR(250) NOT NULL,
        tercero_celular VARCHAR(30) NULL,
        tercero_parentesco NVARCHAR(80) NULL,
        codigo_verificacion VARCHAR(24) NOT NULL,
        codigo_otp_hash VARCHAR(128) NOT NULL,
        canal_envio VARCHAR(20) NOT NULL DEFAULT 'AMBOS',
        estado VARCHAR(20) NOT NULL DEFAULT 'PENDIENTE',
        intentos INT NOT NULL DEFAULT 0,
        expires_at DATETIME2 NOT NULL,
        verified_at DATETIME2 NULL,
        used_at DATETIME2 NULL,
        created_by INT NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETDATE()
    );

    CREATE UNIQUE NONCLUSTERED INDEX UQ_distintivo_aut_tercero_codigo
        ON dbo.distintivo_autorizaciones_tercero (codigo_verificacion);

    CREATE NONCLUSTERED INDEX IX_distintivo_aut_tercero_validacion
        ON dbo.distintivo_autorizaciones_tercero (validacion_id, estado);
END
GO

IF OBJECT_ID('dbo.distintivo_entregas', 'U') IS NOT NULL
BEGIN
    IF COL_LENGTH('dbo.distintivo_entregas', 'tipo_entrega') IS NULL
        ALTER TABLE dbo.distintivo_entregas ADD tipo_entrega VARCHAR(20) NOT NULL CONSTRAINT DF_distintivo_entregas_tipo_entrega DEFAULT 'TITULAR';

    IF COL_LENGTH('dbo.distintivo_entregas', 'autorizacion_tercero_id') IS NULL
        ALTER TABLE dbo.distintivo_entregas ADD autorizacion_tercero_id INT NULL;

    IF COL_LENGTH('dbo.distintivo_entregas', 'codigo_verificacion_tercero') IS NULL
        ALTER TABLE dbo.distintivo_entregas ADD codigo_verificacion_tercero VARCHAR(24) NULL;

    IF COL_LENGTH('dbo.distintivo_entregas', 'tercero_dni') IS NULL
        ALTER TABLE dbo.distintivo_entregas ADD tercero_dni VARCHAR(15) NULL;

    IF COL_LENGTH('dbo.distintivo_entregas', 'tercero_nombre_completo') IS NULL
        ALTER TABLE dbo.distintivo_entregas ADD tercero_nombre_completo NVARCHAR(250) NULL;

    IF COL_LENGTH('dbo.distintivo_entregas', 'tercero_celular') IS NULL
        ALTER TABLE dbo.distintivo_entregas ADD tercero_celular VARCHAR(30) NULL;

    IF COL_LENGTH('dbo.distintivo_entregas', 'tercero_parentesco') IS NULL
        ALTER TABLE dbo.distintivo_entregas ADD tercero_parentesco NVARCHAR(80) NULL;

    IF COL_LENGTH('dbo.distintivo_entregas', 'carta_poder_base64') IS NULL
        ALTER TABLE dbo.distintivo_entregas ADD carta_poder_base64 NVARCHAR(MAX) NULL;

    IF COL_LENGTH('dbo.distintivo_entregas', 'carta_poder_mime') IS NULL
        ALTER TABLE dbo.distintivo_entregas ADD carta_poder_mime VARCHAR(80) NULL;

    IF COL_LENGTH('dbo.distintivo_entregas', 'carta_poder_nombre') IS NULL
        ALTER TABLE dbo.distintivo_entregas ADD carta_poder_nombre NVARCHAR(200) NULL;

    IF COL_LENGTH('dbo.distintivo_entregas', 'dni_colegiado_base64') IS NULL
        ALTER TABLE dbo.distintivo_entregas ADD dni_colegiado_base64 NVARCHAR(MAX) NULL;

    IF COL_LENGTH('dbo.distintivo_entregas', 'dni_colegiado_mime') IS NULL
        ALTER TABLE dbo.distintivo_entregas ADD dni_colegiado_mime VARCHAR(80) NULL;

    IF COL_LENGTH('dbo.distintivo_entregas', 'dni_colegiado_nombre') IS NULL
        ALTER TABLE dbo.distintivo_entregas ADD dni_colegiado_nombre NVARCHAR(200) NULL;

    IF COL_LENGTH('dbo.distintivo_entregas', 'dni_tercero_base64') IS NULL
        ALTER TABLE dbo.distintivo_entregas ADD dni_tercero_base64 NVARCHAR(MAX) NULL;

    IF COL_LENGTH('dbo.distintivo_entregas', 'dni_tercero_mime') IS NULL
        ALTER TABLE dbo.distintivo_entregas ADD dni_tercero_mime VARCHAR(80) NULL;

    IF COL_LENGTH('dbo.distintivo_entregas', 'dni_tercero_nombre') IS NULL
        ALTER TABLE dbo.distintivo_entregas ADD dni_tercero_nombre NVARCHAR(200) NULL;
END
GO

IF OBJECT_ID('dbo.distintivo_entregas', 'U') IS NOT NULL
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM sys.indexes
        WHERE name = 'IX_distintivo_entregas_codigo_verif_tercero'
          AND object_id = OBJECT_ID('dbo.distintivo_entregas')
    )
    BEGIN
        CREATE NONCLUSTERED INDEX IX_distintivo_entregas_codigo_verif_tercero
            ON dbo.distintivo_entregas (codigo_verificacion_tercero)
            WHERE codigo_verificacion_tercero IS NOT NULL;
    END
END
GO
