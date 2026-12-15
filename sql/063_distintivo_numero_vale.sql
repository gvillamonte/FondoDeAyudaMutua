-- ============================================================================
-- 063_distintivo_numero_vale.sql
-- Agrega columna numero_vale (VARCHAR(50)) a dbo.distintivo_entregas y crea
-- índice único filtrado por campaña para entregas activas (estado = 'ENTREGADO').
-- El N° de Vale (Ticket) aplica para TODOS los colegiados; N° de Padrón es
-- exclusivo para Vitalicios. Idempotente.
-- ============================================================================

SET NOCOUNT ON;

IF OBJECT_ID('dbo.distintivo_entregas', 'U') IS NOT NULL
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM sys.columns
        WHERE object_id = OBJECT_ID('dbo.distintivo_entregas')
          AND name = 'numero_vale'
    )
    BEGIN
        ALTER TABLE dbo.distintivo_entregas
            ADD numero_vale VARCHAR(50) NULL;
    END
END
GO

IF OBJECT_ID('dbo.distintivo_entregas', 'U') IS NOT NULL
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM sys.indexes
        WHERE name = 'UQ_distintivo_entregas_numero_vale'
          AND object_id = OBJECT_ID('dbo.distintivo_entregas')
    )
    BEGIN
        CREATE UNIQUE NONCLUSTERED INDEX UQ_distintivo_entregas_numero_vale
            ON dbo.distintivo_entregas (campana_id, numero_vale)
            WHERE estado = 'ENTREGADO' AND numero_vale IS NOT NULL;
    END
END
GO
