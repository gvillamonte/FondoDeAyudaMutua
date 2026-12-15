-- ==============================================================================
-- 062: Campos de garantía y aceptación expresa para pre-registro público de
--      entrega a tercero con Carta Poder (dbo.distintivo_autorizaciones_tercero)
-- ==============================================================================
IF OBJECT_ID('dbo.distintivo_autorizaciones_tercero', 'U') IS NOT NULL
BEGIN
  IF COL_LENGTH('dbo.distintivo_autorizaciones_tercero', 'acepta_autorizacion_tercero') IS NULL
  BEGIN
    ALTER TABLE dbo.distintivo_autorizaciones_tercero
      ADD acepta_autorizacion_tercero BIT NOT NULL
        CONSTRAINT DF_dist_aut_acepta_tercero DEFAULT 0;
  END;

  IF COL_LENGTH('dbo.distintivo_autorizaciones_tercero', 'fecha_aceptacion_tercero') IS NULL
  BEGIN
    ALTER TABLE dbo.distintivo_autorizaciones_tercero
      ADD fecha_aceptacion_tercero DATETIME2 NULL;
  END;
END;
