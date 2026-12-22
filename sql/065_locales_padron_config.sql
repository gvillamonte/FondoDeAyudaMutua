-- ==============================================================================
-- Migración 065: Configuración de N° de Padrón por Sede (dbo.locales.padron_activo)
-- Fecha: 2026-12-19
-- Descripción:
--   Agrega la columna padron_activo BIT NOT NULL DEFAULT (0) en dbo.locales
--   para habilitar o deshabilitar por sede la obligatoriedad del N° de Padrón
--   en todas las entregas (por defecto 0, sin afectar a Almacén Central ni
--   a las sedes donde solo se pide padrón a Vitalicios).
-- ==============================================================================

SET NOCOUNT ON;
GO

IF COL_LENGTH('dbo.locales', 'padron_activo') IS NULL
BEGIN
    ALTER TABLE dbo.locales
        ADD padron_activo BIT NOT NULL CONSTRAINT DF_locales_padron_activo DEFAULT (0);
    PRINT 'Columna padron_activo agregada a dbo.locales (default 0).';
END
GO
