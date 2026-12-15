-- ============================================================================
-- 057_distintivo_numero_padron.sql
-- Agrega columna numero_padron (VARCHAR(50)) a dbo.distintivo_entregas y crea
-- índice único filtrado por campaña para entregas activas (estado = 'ENTREGADO').
-- Idempotente.
-- ============================================================================

SET NOCOUNT ON;

IF OBJECT_ID('dbo.distintivo_entregas', 'U') IS NOT NULL
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM sys.columns
        WHERE object_id = OBJECT_ID('dbo.distintivo_entregas')
          AND name = 'numero_padron'
    )
    BEGIN
        ALTER TABLE dbo.distintivo_entregas
            ADD numero_padron VARCHAR(50) NULL;
    END
END
GO

IF OBJECT_ID('dbo.distintivo_entregas', 'U') IS NOT NULL
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM sys.indexes
        WHERE name = 'UQ_distintivo_entregas_numero_padron'
          AND object_id = OBJECT_ID('dbo.distintivo_entregas')
    )
    BEGIN
        CREATE UNIQUE NONCLUSTERED INDEX UQ_distintivo_entregas_numero_padron
            ON dbo.distintivo_entregas (campana_id, numero_padron)
            WHERE estado = 'ENTREGADO' AND numero_padron IS NOT NULL;
    END
END
GO
