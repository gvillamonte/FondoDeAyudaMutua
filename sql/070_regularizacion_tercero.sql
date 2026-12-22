-- ==============================================================================
-- Migración 070: Habilitación por Administrador para Regularizar Entrega a Tercero
-- Fecha: 2026-12-21
-- Descripción:
--   Agrega regularizacion_tercero_habilitada BIT NOT NULL DEFAULT (0) a
--   dbo.distintivo_entregas para que el Administrador pueda activar al operador
--   que registró la entrega la opción de regularizarla como Tercero (Carta Poder).
-- ==============================================================================

SET NOCOUNT ON;
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

IF COL_LENGTH('dbo.distintivo_entregas', 'regularizacion_tercero_habilitada') IS NULL
BEGIN
    ALTER TABLE dbo.distintivo_entregas
        ADD regularizacion_tercero_habilitada BIT NOT NULL
            CONSTRAINT DF_distintivo_entregas_reg_tercero DEFAULT (0);
END
GO
