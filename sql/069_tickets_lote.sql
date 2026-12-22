-- ==============================================================================
-- Migración 069: Agrupación por Lote/Rango en Tickets por Usuario
-- Fecha: 2026-12-21
-- Descripción:
--   Agrega lote_uid, lote_tipo y lote_etiqueta a dbo.distintivo_usuario_tickets
--   para permitir eliminar un rango completo o ticket unitario únicamente cuando
--   ningún ticket del rango haya sido utilizado.
-- ==============================================================================

SET NOCOUNT ON;
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

IF COL_LENGTH('dbo.distintivo_usuario_tickets', 'lote_uid') IS NULL
BEGIN
    ALTER TABLE dbo.distintivo_usuario_tickets
        ADD lote_uid      VARCHAR(64) NULL,
            lote_tipo     VARCHAR(20) NULL,
            lote_etiqueta VARCHAR(120) NULL;
END
GO
