-- ==============================================================================
-- 061: Configuración de Huellero y Firma Digital por Sede (dbo.locales)
-- ==============================================================================
IF COL_LENGTH('dbo.locales', 'huellero_activo') IS NULL
BEGIN
  ALTER TABLE dbo.locales
    ADD huellero_activo BIT NOT NULL CONSTRAINT DF_locales_huellero_activo DEFAULT 1;
END;

IF COL_LENGTH('dbo.locales', 'firma_activa') IS NULL
BEGIN
  ALTER TABLE dbo.locales
    ADD firma_activa BIT NOT NULL CONSTRAINT DF_locales_firma_activa DEFAULT 1;
END;
