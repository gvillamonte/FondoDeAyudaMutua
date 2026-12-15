-- ============================================================================
-- 056_almacen_combo_imagen.sql
-- Agrega columna imagen_base64 (NVARCHAR(MAX) NULL) a dbo.almacen_combos
-- para almacenar la imagen referencial (PNG/JPG/WEBP) de cada combo creado.
-- Idempotente.
-- ============================================================================

SET NOCOUNT ON;

IF OBJECT_ID('dbo.almacen_combos', 'U') IS NOT NULL
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM sys.columns
        WHERE object_id = OBJECT_ID('dbo.almacen_combos')
          AND name = 'imagen_base64'
    )
    BEGIN
        ALTER TABLE dbo.almacen_combos
            ADD imagen_base64 NVARCHAR(MAX) NULL;
    END
END
GO
