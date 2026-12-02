-- ==============================================================================
-- 035: Blindaje de Seguridad, OTP, Revisión Manual, Auditoría Inmutable
--      y Controles Técnicos de Privacidad (Ley N.º 29733 / D.S. N.º 016-2024-JUS)
--      para el módulo de Actualización de Datos de Colegiados
-- Idempotente: puede ejecutarse múltiples veces sin error.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Tabla: actualizacion_captcha_retos (CAPTCHA generado y validado en servidor)
-- ------------------------------------------------------------------------------
IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('actualizacion_captcha_retos') AND type = 'U')
BEGIN
    CREATE TABLE actualizacion_captcha_retos (
        id              INT IDENTITY(1,1) NOT NULL,
        reto_id         VARCHAR(64)       NOT NULL,
        codigo_hash     VARCHAR(64)       NOT NULL,
        usado           BIT               NOT NULL CONSTRAINT DF_act_captcha_usado DEFAULT 0,
        expires_at      DATETIME2         NOT NULL,
        ip_address      VARCHAR(45)       NULL,
        created_at      DATETIME2         NOT NULL CONSTRAINT DF_act_captcha_created DEFAULT SYSDATETIME(),
        updated_at      DATETIME2         NOT NULL CONSTRAINT DF_act_captcha_updated DEFAULT SYSDATETIME(),

        CONSTRAINT PK_actualizacion_captcha_retos PRIMARY KEY CLUSTERED (id),
        CONSTRAINT UQ_actualizacion_captcha_reto_id UNIQUE (reto_id)
    );

    CREATE INDEX IX_actualizacion_captcha_expires ON actualizacion_captcha_retos(expires_at);
    PRINT 'Tabla actualizacion_captcha_retos creada correctamente';
END
GO

-- ------------------------------------------------------------------------------
-- 2. Tabla: actualizacion_sesiones (Sesión efímera de preguntas, edición 180s y OTP)
-- ------------------------------------------------------------------------------
IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('actualizacion_sesiones') AND type = 'U')
BEGIN
    CREATE TABLE actualizacion_sesiones (
        id                      INT IDENTITY(1,1) NOT NULL,
        token_hash              VARCHAR(64)       NOT NULL,
        colegiado_id            VARCHAR(50)       NOT NULL,
        cip                     VARCHAR(50)       NOT NULL,
        dni_hash                VARCHAR(64)       NOT NULL,
        estado                  VARCHAR(30)       NOT NULL CONSTRAINT DF_act_ses_estado DEFAULT 'PREGUNTAS_PENDIENTES',
        preguntas_json          NVARCHAR(MAX)     NULL,
        recargas_usadas         INT               NOT NULL CONSTRAINT DF_act_ses_recargas DEFAULT 0,
        intentos_preguntas      INT               NOT NULL CONSTRAINT DF_act_ses_intentos DEFAULT 0,
        otp_hash                VARCHAR(64)       NULL,
        otp_destino             VARCHAR(255)      NULL,
        otp_intentos            INT               NOT NULL CONSTRAINT DF_act_ses_otp_int DEFAULT 0,
        otp_reenvios            INT               NOT NULL CONSTRAINT DF_act_ses_otp_reenv DEFAULT 0,
        otp_enviado_at          DATETIME2         NULL,
        otp_expira_en           DATETIME2         NULL,
        payload_pendiente_json  NVARCHAR(MAX)     NULL,
        expires_at              DATETIME2         NOT NULL,
        ip_address              VARCHAR(45)       NULL,
        user_agent              VARCHAR(500)      NULL,
        created_at              DATETIME2         NOT NULL CONSTRAINT DF_act_ses_created DEFAULT SYSDATETIME(),
        updated_at              DATETIME2         NOT NULL CONSTRAINT DF_act_ses_updated DEFAULT SYSDATETIME(),

        CONSTRAINT PK_actualizacion_sesiones PRIMARY KEY CLUSTERED (id),
        CONSTRAINT UQ_actualizacion_sesiones_token_hash UNIQUE (token_hash)
    );

    CREATE INDEX IX_actualizacion_sesiones_cip ON actualizacion_sesiones(cip);
    CREATE INDEX IX_actualizacion_sesiones_estado ON actualizacion_sesiones(estado);
    CREATE INDEX IX_actualizacion_sesiones_expires ON actualizacion_sesiones(expires_at);
    PRINT 'Tabla actualizacion_sesiones creada correctamente';
END
GO

-- ------------------------------------------------------------------------------
-- 3. Tabla: actualizacion_politicas_privacidad (Deber de Información Art. 18 LPDP)
-- ------------------------------------------------------------------------------
IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('actualizacion_politicas_privacidad') AND type = 'U')
BEGIN
    CREATE TABLE actualizacion_politicas_privacidad (
        id                              INT IDENTITY(1,1) NOT NULL,
        version                         VARCHAR(50)       NOT NULL,
        titulo                          NVARCHAR(200)     NOT NULL,
        titular_banco                   NVARCHAR(250)     NOT NULL,
        domicilio_titular               NVARCHAR(300)     NOT NULL,
        codigo_rnpdp                    VARCHAR(100)      NULL,
        finalidades_necesarias          NVARCHAR(MAX)     NOT NULL,
        finalidades_opcionales          NVARCHAR(MAX)     NOT NULL,
        destinatarios_transferencias    NVARCHAR(1000)    NULL,
        plazo_conservacion              NVARCHAR(500)     NOT NULL,
        info_decisiones_automatizadas   NVARCHAR(500)     NOT NULL,
        canal_arco_email                VARCHAR(255)      NOT NULL,
        canal_arco_presencial           NVARCHAR(300)     NOT NULL,
        url_politica_privacidad         NVARCHAR(500)     NULL,
        texto_declaracion_jurada        NVARCHAR(MAX)     NOT NULL,
        texto_hash                      VARCHAR(64)       NOT NULL,
        aprobado_legal                  BIT               NOT NULL CONSTRAINT DF_act_pol_aprob DEFAULT 0,
        activo                          BIT               NOT NULL CONSTRAINT DF_act_pol_activo DEFAULT 1,
        actualizado_por                 NVARCHAR(36)      NULL,
        created_at                      DATETIME2         NOT NULL CONSTRAINT DF_act_pol_created DEFAULT SYSDATETIME(),
        updated_at                      DATETIME2         NOT NULL CONSTRAINT DF_act_pol_updated DEFAULT SYSDATETIME(),

        CONSTRAINT PK_actualizacion_politicas_privacidad PRIMARY KEY CLUSTERED (id),
        CONSTRAINT UQ_actualizacion_politicas_version UNIQUE (version)
    );

    CREATE INDEX IX_actualizacion_politicas_activo ON actualizacion_politicas_privacidad(activo);
    PRINT 'Tabla actualizacion_politicas_privacidad creada correctamente';
END
GO

-- Semilla inicial base editable (aprobado_legal = 0 hasta validación por Asesoría Legal)
IF NOT EXISTS (SELECT 1 FROM actualizacion_politicas_privacidad WHERE version = 'LPDP-2026-v1')
BEGIN
    INSERT INTO actualizacion_politicas_privacidad (
        version,
        titulo,
        titular_banco,
        domicilio_titular,
        codigo_rnpdp,
        finalidades_necesarias,
        finalidades_opcionales,
        destinatarios_transferencias,
        plazo_conservacion,
        info_decisiones_automatizadas,
        canal_arco_email,
        canal_arco_presencial,
        url_politica_privacidad,
        texto_declaracion_jurada,
        texto_hash,
        aprobado_legal,
        activo
    )
    VALUES (
        'LPDP-2026-v1',
        N'Cláusula Informativa de Protección de Datos Personales (Ley N.º 29733 y D.S. N.º 016-2024-JUS)',
        N'Colegio de Ingenieros del Perú — Consejo Departamental Cusco',
        N'Urb. Larapa Grande A-1, San Jerónimo, Cusco, Perú (editable desde el panel administrativo)',
        NULL,
        N'Mantener actualizado el padrón oficial de colegiados, emitir constancias y certificados de habilidad, gestionar beneficios institucionales (FAM/ISS), validar la identidad del titular y remitir notificaciones administrativas u operativas vinculadas a la colegiatura. Los campos marcados con (*) son obligatorios para completar la actualización; los demás son facultativos.',
        N'Enviar comunicaciones informativas adicionales sobre cursos, diplomados, congresos institucionales, actividades gremiales y enlaces a canales informativos de su Capítulo Profesional (autorización facultativa y revocable).',
        N'Los datos son tratados por el CIP Consejo Departamental Cusco y, de ser estrictamente necesario para la prestación técnica del servicio (infraestructura de servidores y envío de correos electrónicos), por proveedores que actúan como encargados de tratamiento bajo deber de confidencialidad.',
        N'Los datos personales del padrón colegial y su trazabilidad de cambios se conservarán durante la vigencia de la relación colegial y posteriormente por los plazos exigidos por normativa legal, estatutaria y de auditoría aplicable.',
        N'El tratamiento realizado mediante este portal no adopta decisiones automatizadas basadas en elaboración de perfiles que produzcan efectos jurídicos perjudiciales para el colegiado. Los cambios críticos de filiación o sin acceso al correo previo son revisados por personal autorizado.',
        'mesadepartes@cipcusco.org.pe',
        N'Mesa de Partes del Consejo Departamental Cusco (trámite gratuito de derechos de Acceso, Rectificación, Cancelación, Oposición y Portabilidad)',
        NULL,
        N'Declaro bajo juramento que los datos personales consignados en este formulario son verídicos, vigentes y corresponden a mi persona como colegiado titular, y confirmo haber leído la Cláusula Informativa sobre el tratamiento de mis datos personales conforme a la Ley N.º 29733 y su Reglamento (D.S. N.º 016-2024-JUS).',
        'DRAFT_HASH_PENDIENTE_RECALCULO_SERVICIO',
        0,
        1
    );
    PRINT 'Versión base LPDP-2026-v1 insertada en actualizacion_politicas_privacidad';
END
GO

-- ------------------------------------------------------------------------------
-- 4. Alteraciones en colegiado_actualizaciones (Términos, Consentimiento, OTP y Revisión)
-- ------------------------------------------------------------------------------
IF EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('colegiado_actualizaciones') AND type = 'U')
BEGIN
    IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'colegiado_actualizaciones' AND COLUMN_NAME = 'acepto_terminos')
    BEGIN
        ALTER TABLE colegiado_actualizaciones ADD
            acepto_terminos BIT NOT NULL CONSTRAINT DF_col_act_acepto DEFAULT 0,
            terminos_version VARCHAR(50) NULL,
            terminos_hash VARCHAR(64) NULL,
            acepto_terminos_at DATETIME2 NULL,
            consiente_comunicaciones_opcionales BIT NOT NULL CONSTRAINT DF_col_act_com_opc DEFAULT 0;
        PRINT 'Columnas de privacidad/consentimiento agregadas a colegiado_actualizaciones';
    END

    IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'colegiado_actualizaciones' AND COLUMN_NAME = 'requiere_revision')
    BEGIN
        ALTER TABLE colegiado_actualizaciones ADD
            requiere_revision BIT NOT NULL CONSTRAINT DF_col_act_req_rev DEFAULT 0,
            motivo_revision VARCHAR(100) NULL,
            estado_revision VARCHAR(30) NOT NULL CONSTRAINT DF_col_act_est_rev DEFAULT 'NO_REQUIERE',
            revisado_por NVARCHAR(36) NULL,
            revisado_at DATETIME2 NULL,
            observacion_revision NVARCHAR(500) NULL,
            otp_verificado BIT NOT NULL CONSTRAINT DF_col_act_otp_ver DEFAULT 0,
            otp_destino VARCHAR(255) NULL,
            alerta_correo_anterior_enviada BIT NOT NULL CONSTRAINT DF_col_act_alerta_prev DEFAULT 0;
        PRINT 'Columnas de revisión manual y OTP agregadas a colegiado_actualizaciones';
    END

    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_colegiado_actualizaciones_estado_rev' AND object_id = OBJECT_ID('colegiado_actualizaciones'))
    BEGIN
        CREATE INDEX IX_colegiado_actualizaciones_estado_rev ON colegiado_actualizaciones(estado_revision);
    END

    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_colegiado_actualizaciones_cip_created' AND object_id = OBJECT_ID('colegiado_actualizaciones'))
    BEGIN
        CREATE INDEX IX_colegiado_actualizaciones_cip_created ON colegiado_actualizaciones(cip, created_at DESC);
    END
END
GO

-- ------------------------------------------------------------------------------
-- 5. Tabla colegiado_seguridad_bloqueos: asegurar existencia + desactivación lógica (sin DELETE)
-- ------------------------------------------------------------------------------
IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('colegiado_seguridad_bloqueos') AND type = 'U')
BEGIN
    CREATE TABLE colegiado_seguridad_bloqueos (
        id                  NVARCHAR(36)  NOT NULL CONSTRAINT DF_col_seg_bloq_id DEFAULT NEWID(),
        cip                 VARCHAR(50)   NOT NULL,
        dni                 VARCHAR(20)   NULL,
        intentos_fallidos   INT           NOT NULL CONSTRAINT DF_col_seg_bloq_int DEFAULT 1,
        bloqueado_hasta     DATETIME2     NULL,
        ip_address          VARCHAR(45)   NULL,
        motivo              NVARCHAR(200) NULL CONSTRAINT DF_col_seg_bloq_motivo DEFAULT 'EXCESO_INTENTOS_PREGUNTAS',
        activo              BIT           NOT NULL CONSTRAINT DF_col_seg_bloq_activo DEFAULT 1,
        desbloqueado_at     DATETIME2     NULL,
        desbloqueado_por    NVARCHAR(36)  NULL,
        desbloqueado_motivo NVARCHAR(200) NULL,
        created_at          DATETIME2     NOT NULL CONSTRAINT DF_col_seg_bloq_created DEFAULT SYSDATETIME(),
        updated_at          DATETIME2     NOT NULL CONSTRAINT DF_col_seg_bloq_updated DEFAULT SYSDATETIME(),

        CONSTRAINT PK_colegiado_seguridad_bloqueos PRIMARY KEY CLUSTERED (id)
    );
    CREATE INDEX IX_colegiado_seguridad_bloqueos_cip ON colegiado_seguridad_bloqueos(cip);
    CREATE INDEX IX_colegiado_seguridad_bloqueos_hasta ON colegiado_seguridad_bloqueos(bloqueado_hasta);
    PRINT 'Tabla colegiado_seguridad_bloqueos creada con columnas de trazabilidad';
END
ELSE
BEGIN
    IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'colegiado_seguridad_bloqueos' AND COLUMN_NAME = 'activo')
    BEGIN
        ALTER TABLE colegiado_seguridad_bloqueos ADD
            activo BIT NOT NULL CONSTRAINT DF_col_seg_bloq_activo DEFAULT 1,
            desbloqueado_at DATETIME2 NULL,
            desbloqueado_por NVARCHAR(36) NULL,
            desbloqueado_motivo NVARCHAR(200) NULL;
        PRINT 'Columnas de desactivación lógica agregadas a colegiado_seguridad_bloqueos';
    END
END
GO

-- ------------------------------------------------------------------------------
-- 6. Usuario de sistema no interactivo para auditoría del Portal Público
--    Evita atribuir acciones de colegiados al primer ADMINISTRADOR en audit_logs
-- ------------------------------------------------------------------------------
IF EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('roles') AND type = 'U')
BEGIN
    IF NOT EXISTS (SELECT 1 FROM roles WHERE id = 'SISTEMA_PORTAL')
    BEGIN
        INSERT INTO roles (id, nombre, descripcion, modulos, activo)
        VALUES ('SISTEMA_PORTAL', N'Sistema Portal Público', N'Cuenta técnica no interactiva para auditoría del portal de autoservicio de colegiados', '[]', 0);
        PRINT 'Rol técnico inactivo SISTEMA_PORTAL creado';
    END
END
GO

IF EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('usuarios') AND type = 'U')
BEGIN
    IF NOT EXISTS (SELECT 1 FROM usuarios WHERE id = '00000000-0000-0000-0000-000000000001')
       AND NOT EXISTS (SELECT 1 FROM usuarios WHERE username = 'portal_colegiados')
    BEGIN
        DECLARE @rolSistema VARCHAR(50) = CASE
            WHEN EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('roles') AND type = 'U')
                 AND EXISTS (SELECT 1 FROM roles WHERE id = 'SISTEMA_PORTAL')
            THEN 'SISTEMA_PORTAL'
            ELSE 'AUDITOR'
        END;

        INSERT INTO usuarios (id, username, email, password_hash, nombre_completo, rol, activo)
        VALUES (
            '00000000-0000-0000-0000-000000000001',
            'portal_colegiados',
            'portal-colegiados@sistema.local',
            '!DISABLED_SYSTEM_ACCOUNT_NO_LOGIN!',
            N'Portal Público de Colegiados (Autoservicio)',
            @rolSistema,
            0
        );
        PRINT 'Usuario técnico inactivo portal_colegiados creado para audit_logs';
    END
END
GO

-- ------------------------------------------------------------------------------
-- 7. Trigger de Inmutabilidad en audit_logs (bloquea UPDATE y DELETE a nivel BD)
-- ------------------------------------------------------------------------------
IF EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('audit_logs') AND type = 'U')
BEGIN
    IF OBJECT_ID('trg_audit_logs_immutable', 'TR') IS NOT NULL
        DROP TRIGGER trg_audit_logs_immutable;
END
GO

IF EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('audit_logs') AND type = 'U')
BEGIN
    EXEC('
        CREATE TRIGGER trg_audit_logs_immutable
        ON audit_logs
        INSTEAD OF UPDATE, DELETE
        AS
        BEGIN
            SET NOCOUNT ON;
            RAISERROR(''La tabla audit_logs es inmutable: no se permiten operaciones UPDATE ni DELETE.'', 16, 1);
            ROLLBACK TRANSACTION;
        END
    ');
    PRINT 'Trigger trg_audit_logs_immutable creado en audit_logs';
END
GO
