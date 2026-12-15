-- ============================================================================
-- 055_distintivo_firma_opcional.sql
-- Hace opcional firma_remota_id en dbo.distintivo_entregas (la huella digital
-- queda como único requisito biométrico obligatorio de entrega).
-- Idempotente y seguro para re-ejecución.
-- ============================================================================

SET NOCOUNT ON;

IF OBJECT_ID('dbo.distintivo_entregas', 'U') IS NOT NULL
BEGIN
    -- 1. Eliminar restricción UNIQUE previa sobre firma_remota_id (en SQL Server
    --    una restricción UNIQUE solo permite un NULL; se reemplaza por índice filtrado).
    IF EXISTS (
        SELECT 1
        FROM sys.key_constraints
        WHERE name = 'UQ_distintivo_entregas_firma'
          AND parent_object_id = OBJECT_ID('dbo.distintivo_entregas')
    )
    BEGIN
        ALTER TABLE dbo.distintivo_entregas DROP CONSTRAINT UQ_distintivo_entregas_firma;
    END

    -- 2. Permitir NULL en firma_remota_id
    IF EXISTS (
        SELECT 1
        FROM sys.columns
        WHERE object_id = OBJECT_ID('dbo.distintivo_entregas')
          AND name = 'firma_remota_id'
          AND is_nullable = 0
    )
    BEGIN
        ALTER TABLE dbo.distintivo_entregas ALTER COLUMN firma_remota_id INT NULL;
    END

    -- 3. Crear índice único filtrado para conservar unicidad cuando sí exista firma_remota_id
    IF NOT EXISTS (
        SELECT 1
        FROM sys.indexes
        WHERE name = 'UQ_distintivo_entregas_firma'
          AND object_id = OBJECT_ID('dbo.distintivo_entregas')
    )
    BEGIN
        CREATE UNIQUE NONCLUSTERED INDEX UQ_distintivo_entregas_firma
            ON dbo.distintivo_entregas (firma_remota_id)
            WHERE firma_remota_id IS NOT NULL;
    END
END
GO
