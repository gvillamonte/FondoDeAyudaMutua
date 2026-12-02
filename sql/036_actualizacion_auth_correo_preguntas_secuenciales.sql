-- ==============================================================================
-- 036: Autenticación por Correo Electrónico (OTP 5 min) y Preguntas Secuenciales
--      Elimina dependencia de CIP/DNI en el inicio de sesión del portal.
-- Idempotente: puede ejecutarse múltiples veces sin error.
-- ==============================================================================

IF EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('actualizacion_sesiones') AND type = 'U')
BEGIN
    IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'actualizacion_sesiones' AND COLUMN_NAME = 'canal_auth')
    BEGIN
        ALTER TABLE actualizacion_sesiones ADD
            canal_auth VARCHAR(15) NOT NULL CONSTRAINT DF_act_ses_canal DEFAULT 'EMAIL',
            identificador_hash VARCHAR(64) NULL,
            pregunta_actual_idx INT NOT NULL CONSTRAINT DF_act_ses_preg_idx DEFAULT 0;
        PRINT 'Columnas canal_auth, identificador_hash y pregunta_actual_idx agregadas a actualizacion_sesiones';
    END

    -- Permitir NULL en colegiado_id, cip y dni_hash para sesiones dummy anti-enumeración y flujo sin DNI
    ALTER TABLE actualizacion_sesiones ALTER COLUMN colegiado_id VARCHAR(50) NULL;
    ALTER TABLE actualizacion_sesiones ALTER COLUMN cip VARCHAR(50) NULL;
    ALTER TABLE actualizacion_sesiones ALTER COLUMN dni_hash VARCHAR(64) NULL;
    ALTER TABLE actualizacion_sesiones ALTER COLUMN estado VARCHAR(50) NOT NULL;

    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_actualizacion_sesiones_identificador' AND object_id = OBJECT_ID('actualizacion_sesiones'))
    BEGIN
        CREATE INDEX IX_actualizacion_sesiones_identificador ON actualizacion_sesiones(identificador_hash);
    END
END
GO

IF EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('colegiado_seguridad_bloqueos') AND type = 'U')
BEGIN
    IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'colegiado_seguridad_bloqueos' AND COLUMN_NAME = 'identificador_hash')
    BEGIN
        ALTER TABLE colegiado_seguridad_bloqueos ADD
            identificador_hash VARCHAR(64) NULL;
        PRINT 'Columna identificador_hash agregada a colegiado_seguridad_bloqueos';
    END

    ALTER TABLE colegiado_seguridad_bloqueos ALTER COLUMN cip VARCHAR(50) NULL;

    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_colegiado_seguridad_bloqueos_identificador' AND object_id = OBJECT_ID('colegiado_seguridad_bloqueos'))
    BEGIN
        CREATE INDEX IX_colegiado_seguridad_bloqueos_identificador ON colegiado_seguridad_bloqueos(identificador_hash);
    END
END
GO
