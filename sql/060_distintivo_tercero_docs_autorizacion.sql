-- ============================================================================
-- 060_distintivo_tercero_docs_autorizacion.sql
-- Agrega columnas de documentos adjuntos (Carta Poder, DNI Colegiado,
-- DNI Quien Recoge) a dbo.distintivo_autorizaciones_tercero para que la misma
-- persona pueda subirlos desde el enlace público antes de recoger en ventanilla.
-- Idempotente.
-- ============================================================================

SET NOCOUNT ON;

IF OBJECT_ID('dbo.distintivo_autorizaciones_tercero', 'U') IS NOT NULL
BEGIN
    IF COL_LENGTH('dbo.distintivo_autorizaciones_tercero', 'carta_poder_base64') IS NULL
        ALTER TABLE dbo.distintivo_autorizaciones_tercero ADD carta_poder_base64 NVARCHAR(MAX) NULL;

    IF COL_LENGTH('dbo.distintivo_autorizaciones_tercero', 'carta_poder_mime') IS NULL
        ALTER TABLE dbo.distintivo_autorizaciones_tercero ADD carta_poder_mime VARCHAR(80) NULL;

    IF COL_LENGTH('dbo.distintivo_autorizaciones_tercero', 'carta_poder_nombre') IS NULL
        ALTER TABLE dbo.distintivo_autorizaciones_tercero ADD carta_poder_nombre NVARCHAR(200) NULL;

    IF COL_LENGTH('dbo.distintivo_autorizaciones_tercero', 'dni_colegiado_base64') IS NULL
        ALTER TABLE dbo.distintivo_autorizaciones_tercero ADD dni_colegiado_base64 NVARCHAR(MAX) NULL;

    IF COL_LENGTH('dbo.distintivo_autorizaciones_tercero', 'dni_colegiado_mime') IS NULL
        ALTER TABLE dbo.distintivo_autorizaciones_tercero ADD dni_colegiado_mime VARCHAR(80) NULL;

    IF COL_LENGTH('dbo.distintivo_autorizaciones_tercero', 'dni_colegiado_nombre') IS NULL
        ALTER TABLE dbo.distintivo_autorizaciones_tercero ADD dni_colegiado_nombre NVARCHAR(200) NULL;

    IF COL_LENGTH('dbo.distintivo_autorizaciones_tercero', 'dni_tercero_base64') IS NULL
        ALTER TABLE dbo.distintivo_autorizaciones_tercero ADD dni_tercero_base64 NVARCHAR(MAX) NULL;

    IF COL_LENGTH('dbo.distintivo_autorizaciones_tercero', 'dni_tercero_mime') IS NULL
        ALTER TABLE dbo.distintivo_autorizaciones_tercero ADD dni_tercero_mime VARCHAR(80) NULL;

    IF COL_LENGTH('dbo.distintivo_autorizaciones_tercero', 'dni_tercero_nombre') IS NULL
        ALTER TABLE dbo.distintivo_autorizaciones_tercero ADD dni_tercero_nombre NVARCHAR(200) NULL;
END
GO
