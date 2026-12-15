-- ============================================================================
-- 058_normalizar_locales_sedes.sql
-- Normaliza los códigos y nombres de las 3 sedes institucionales en dbo.locales:
-- CUSCO, SICUANI y QUILLABAMBA.
-- Idempotente.
-- ============================================================================

SET NOCOUNT ON;

IF OBJECT_ID('dbo.locales', 'U') IS NOT NULL
BEGIN
    IF EXISTS (SELECT 1 FROM dbo.locales WHERE id = 1)
       AND NOT EXISTS (SELECT 1 FROM dbo.locales WHERE codigo = 'LOC-CUSCO' AND id <> 1)
    BEGIN
        UPDATE dbo.locales
        SET codigo = 'LOC-CUSCO',
            nombre = 'CUSCO',
            updated_at = GETDATE()
        WHERE id = 1;
    END

    IF EXISTS (SELECT 1 FROM dbo.locales WHERE id = 2)
       AND NOT EXISTS (SELECT 1 FROM dbo.locales WHERE codigo = 'LOC-SICUANI' AND id <> 2)
    BEGIN
        UPDATE dbo.locales
        SET codigo = 'LOC-SICUANI',
            nombre = 'SICUANI',
            updated_at = GETDATE()
        WHERE id = 2;
    END

    IF EXISTS (SELECT 1 FROM dbo.locales WHERE id = 3)
       AND NOT EXISTS (SELECT 1 FROM dbo.locales WHERE codigo = 'LOC-QUILLABAMBA' AND id <> 3)
    BEGIN
        UPDATE dbo.locales
        SET codigo = 'LOC-QUILLABAMBA',
            nombre = 'QUILLABAMBA',
            updated_at = GETDATE()
        WHERE id = 3;
    END
END
GO
