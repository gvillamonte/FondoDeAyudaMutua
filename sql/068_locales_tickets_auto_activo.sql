-- ==============================================================================
-- Migración 068: Configuración de Ticket Automático por Sede (Inactivo por defecto)
-- Fecha: 2026-12-21
-- Descripción:
--   Agrega tickets_auto_activo a dbo.locales (por defecto 0 = INACTIVO),
--   permitiendo activar/desactivar por sede la asignación automática de tickets
--   por usuario desde el módulo Configuraciones sin afectar las sedes actuales.
-- ==============================================================================

SET NOCOUNT ON;
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

IF COL_LENGTH('dbo.locales', 'tickets_auto_activo') IS NULL
BEGIN
    ALTER TABLE dbo.locales
        ADD tickets_auto_activo BIT NOT NULL
            CONSTRAINT DF_locales_tickets_auto_activo DEFAULT (0);
END
GO
