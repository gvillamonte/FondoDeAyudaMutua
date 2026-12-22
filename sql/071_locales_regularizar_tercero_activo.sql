-- ==============================================================================
-- Migración 071: Habilitar/Deshabilitar modificación Titular <-> Tercero por Sede
-- Fecha: 2026-12-22
-- Descripción:
--   Agrega regularizar_tercero_activo a dbo.locales (por defecto 0 = INACTIVO),
--   permitiendo al Administrador habilitar y deshabilitar desde Configuraciones
--   que el operador pueda modificar el tipo de entrega (Titular <-> Tercero).
-- ==============================================================================

SET NOCOUNT ON;
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

IF COL_LENGTH('dbo.locales', 'regularizar_tercero_activo') IS NULL
BEGIN
    ALTER TABLE dbo.locales
        ADD regularizar_tercero_activo BIT NOT NULL
            CONSTRAINT DF_locales_regularizar_tercero_activo DEFAULT (0);
END
GO
