-- ==============================================================================
-- Migración 066: N° de Padrón independiente por local (sede)
-- Fecha: 2026-12-21
-- Descripción:
--   Reemplaza el índice único UQ_distintivo_entregas_numero_padron de
--   (campana_id, numero_padron) a (campana_id, local_id, numero_padron) para
--   que cada local/sede tenga su propia numeración de padrón independiente.
-- ==============================================================================

SET NOCOUNT ON;
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

IF EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE name = 'UQ_distintivo_entregas_numero_padron'
      AND object_id = OBJECT_ID('dbo.distintivo_entregas')
)
BEGIN
    DROP INDEX UQ_distintivo_entregas_numero_padron ON dbo.distintivo_entregas;
END
GO

CREATE UNIQUE NONCLUSTERED INDEX UQ_distintivo_entregas_numero_padron
    ON dbo.distintivo_entregas (campana_id, local_id, numero_padron)
    WHERE estado = 'ENTREGADO' AND numero_padron IS NOT NULL;
GO
