-- ==============================================================================
-- MIGRACIÓN 045: Submódulo Distintivo (Entrega de Morral, Calendario y Beca QR)
-- Base de datos: DBCIPBeneficios (SQL Server)
-- Estándares:
--   - PK numérica INT IDENTITY(1,1) en todas las tablas nuevas
--   - Normalización estricta 3FN: distintivo_campanas, distintivo_validaciones,
--     distintivo_firmas_remotas, distintivo_entregas, distintivo_entrega_items,
--     distintivo_notificaciones
--   - Integración read-only con LEGACY_DB (colegiado_id VARCHAR(50))
--   - Evidencia biométrica (SecuGen) + firma remota con token SHA-256 único
--   - Garantía física de no duplicidad por campaña/colegiado
--   - Permisos RBAC para todos los roles activos excepto DIRECTORIO
-- Idempotente: puede re-ejecutarse múltiples veces sin error.
-- ==============================================================================

USE DBCIPBeneficios;
GO

SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

-- ==============================================================================
-- 1. TABLAS NORMALIZADAS (3FN)
-- ==============================================================================

-- 1.1 Campañas / Reglas vigentes de Distintivo
IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.distintivo_campanas') AND type = 'U')
BEGIN
    CREATE TABLE dbo.distintivo_campanas (
        id                    INT IDENTITY(1,1) NOT NULL,
        codigo                VARCHAR(30)       NOT NULL,
        nombre                NVARCHAR(150)     NOT NULL,
        fecha_corte_ordinario DATE              NOT NULL,
        cuota_mensual_ref     DECIMAL(10,2)     NOT NULL CONSTRAINT DF_dist_camp_cuota DEFAULT (22.00),
        descripcion           NVARCHAR(500)     NULL,
        activo                BIT               NOT NULL CONSTRAINT DF_dist_camp_activo DEFAULT (1),
        created_at            DATETIME2         NOT NULL CONSTRAINT DF_dist_camp_created DEFAULT (GETDATE()),
        updated_at            DATETIME2         NOT NULL CONSTRAINT DF_dist_camp_updated DEFAULT (GETDATE()),

        CONSTRAINT PK_distintivo_campanas PRIMARY KEY CLUSTERED (id),
        CONSTRAINT UQ_distintivo_campanas_codigo UNIQUE (codigo)
    );
    CREATE INDEX IX_distintivo_campanas_activo ON dbo.distintivo_campanas (activo, id DESC);
END
GO

-- 1.2 Registro de Validaciones e Intentos Bloqueados (Trazabilidad)
IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.distintivo_validaciones') AND type = 'U')
BEGIN
    CREATE TABLE dbo.distintivo_validaciones (
        id                      INT IDENTITY(1,1) NOT NULL,
        campana_id              INT               NOT NULL,
        colegiado_id            VARCHAR(50)       NOT NULL, -- Referencia lógica a LEGACY_DB TColegiado.nIdColegiado
        dni                     VARCHAR(20)       NOT NULL,
        cip                     VARCHAR(30)       NOT NULL,
        nombre_completo         NVARCHAR(250)     NOT NULL,
        capitulo                NVARCHAR(200)     NULL,
        email_registrado        VARCHAR(255)      NULL,
        celular_registrado      VARCHAR(40)       NULL,
        tipo_asociado           VARCHAR(30)       NOT NULL,
        condicion_detectada     VARCHAR(40)       NOT NULL,
        elegible                BIT               NOT NULL,
        estado_validacion       VARCHAR(30)       NOT NULL,
        fecha_ultimo_pago       DATE              NULL,
        fecha_habilitado        DATE              NULL,
        meses_adeudados         INT               NOT NULL CONSTRAINT DF_dist_val_meses DEFAULT (0),
        monto_adeudado          DECIMAL(12,2)     NOT NULL CONSTRAINT DF_dist_val_monto DEFAULT (0),
        motivo_bloqueo          NVARCHAR(500)     NULL,
        detalle_validacion_json NVARCHAR(MAX)     NULL,
        validado_por            UNIQUEIDENTIFIER  NULL,
        ip_address              VARCHAR(45)       NULL,
        created_at              DATETIME2         NOT NULL CONSTRAINT DF_dist_val_created DEFAULT (GETDATE()),
        updated_at              DATETIME2         NOT NULL CONSTRAINT DF_dist_val_updated DEFAULT (GETDATE()),

        CONSTRAINT PK_distintivo_validaciones PRIMARY KEY CLUSTERED (id),
        CONSTRAINT CK_distintivo_val_estado CHECK (estado_validacion IN ('ELEGIBLE', 'BLOQUEADO')),
        CONSTRAINT FK_distintivo_validaciones_distintivo_campanas
            FOREIGN KEY (campana_id) REFERENCES dbo.distintivo_campanas(id),
        CONSTRAINT FK_distintivo_validaciones_usuarios
            FOREIGN KEY (validado_por) REFERENCES dbo.usuarios(id)
    );

    CREATE INDEX IX_distintivo_val_colegiado ON dbo.distintivo_validaciones (colegiado_id, created_at DESC);
    CREATE INDEX IX_distintivo_val_cip_dni ON dbo.distintivo_validaciones (cip, dni);
    CREATE INDEX IX_distintivo_val_estado ON dbo.distintivo_validaciones (estado_validacion, created_at DESC);
END
GO

-- 1.3 Sesiones de Firma Remota (Token SHA-256 de un solo uso + Expiración + Auditoría)
IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.distintivo_firmas_remotas') AND type = 'U')
BEGIN
    CREATE TABLE dbo.distintivo_firmas_remotas (
        id                 INT IDENTITY(1,1) NOT NULL,
        validacion_id      INT               NOT NULL,
        colegiado_id       VARCHAR(50)       NOT NULL,
        dni                VARCHAR(20)       NOT NULL,
        cip                VARCHAR(30)       NOT NULL,
        nombre_completo    NVARCHAR(250)     NOT NULL,
        celular_destino    VARCHAR(40)       NOT NULL,
        token_hash         VARCHAR(64)       NOT NULL,
        estado             VARCHAR(20)       NOT NULL CONSTRAINT DF_dist_firma_estado DEFAULT ('PENDIENTE'),
        expires_at         DATETIME2         NOT NULL,
        firma_base64       NVARCHAR(MAX)     NULL,
        firma_sha256       VARCHAR(64)       NULL,
        firmado_at         DATETIME2         NULL,
        firmado_ip         VARCHAR(45)       NULL,
        firmado_user_agent NVARCHAR(500)     NULL,
        generado_por       UNIQUEIDENTIFIER  NULL,
        created_at         DATETIME2         NOT NULL CONSTRAINT DF_dist_firma_created DEFAULT (GETDATE()),
        updated_at         DATETIME2         NOT NULL CONSTRAINT DF_dist_firma_updated DEFAULT (GETDATE()),

        CONSTRAINT PK_distintivo_firmas_remotas PRIMARY KEY CLUSTERED (id),
        CONSTRAINT UQ_distintivo_firmas_token_hash UNIQUE (token_hash),
        CONSTRAINT CK_distintivo_firmas_estado CHECK (estado IN ('PENDIENTE', 'FIRMADO', 'EXPIRADO', 'ANULADO')),
        CONSTRAINT FK_distintivo_firmas_remotas_distintivo_validaciones
            FOREIGN KEY (validacion_id) REFERENCES dbo.distintivo_validaciones(id),
        CONSTRAINT FK_distintivo_firmas_remotas_usuarios
            FOREIGN KEY (generado_por) REFERENCES dbo.usuarios(id)
    );

    CREATE INDEX IX_distintivo_firmas_validacion ON dbo.distintivo_firmas_remotas (validacion_id, estado);
    CREATE INDEX IX_distintivo_firmas_expires ON dbo.distintivo_firmas_remotas (expires_at);
END
GO

-- 1.4 Entregas de Distintivo (Cabecera + Huella SecuGen + Firma Remota)
IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.distintivo_entregas') AND type = 'U')
BEGIN
    CREATE TABLE dbo.distintivo_entregas (
        id                     INT IDENTITY(1,1) NOT NULL,
        codigo                 VARCHAR(30)       NOT NULL,
        campana_id             INT               NOT NULL,
        validacion_id          INT               NOT NULL,
        firma_remota_id        INT               NOT NULL,
        colegiado_id           VARCHAR(50)       NOT NULL,
        dni                    VARCHAR(20)       NOT NULL,
        cip                    VARCHAR(30)       NOT NULL,
        nombre_completo        NVARCHAR(250)     NOT NULL,
        capitulo               NVARCHAR(200)     NULL,
        email_colegiado        VARCHAR(255)      NOT NULL,
        celular_colegiado      VARCHAR(40)       NOT NULL,
        condicion_colegiado    VARCHAR(40)       NOT NULL,
        estado_validacion      VARCHAR(30)       NOT NULL CONSTRAINT DF_dist_ent_estval DEFAULT ('ELEGIBLE'),
        fecha_entrega          DATETIME2         NOT NULL CONSTRAINT DF_dist_ent_fecha DEFAULT (GETDATE()),
        estado                 VARCHAR(20)       NOT NULL CONSTRAINT DF_dist_ent_estado DEFAULT ('ENTREGADO'),
        observaciones          NVARCHAR(1000)    NULL,
        motivo_anulacion       NVARCHAR(500)     NULL,
        huella_png_base64      NVARCHAR(MAX)     NOT NULL,
        huella_template_base64 NVARCHAR(MAX)     NULL,
        huella_sha256          VARCHAR(64)       NOT NULL,
        huella_calidad         INT               NULL,
        huella_nfiq            INT               NULL,
        huella_dispositivo     NVARCHAR(150)     NULL,
        huella_capturada_at    DATETIME2         NOT NULL CONSTRAINT DF_dist_ent_huella_at DEFAULT (GETDATE()),
        entregado_por          UNIQUEIDENTIFIER  NULL,
        anulado_por            UNIQUEIDENTIFIER  NULL,
        anulado_at             DATETIME2         NULL,
        created_at             DATETIME2         NOT NULL CONSTRAINT DF_dist_ent_created DEFAULT (GETDATE()),
        updated_at             DATETIME2         NOT NULL CONSTRAINT DF_dist_ent_updated DEFAULT (GETDATE()),

        CONSTRAINT PK_distintivo_entregas PRIMARY KEY CLUSTERED (id),
        CONSTRAINT UQ_distintivo_entregas_codigo UNIQUE (codigo),
        CONSTRAINT UQ_distintivo_entregas_firma UNIQUE (firma_remota_id),
        CONSTRAINT CK_distintivo_entregas_estado CHECK (estado IN ('ENTREGADO', 'ANULADO')),
        CONSTRAINT FK_distintivo_entregas_distintivo_campanas
            FOREIGN KEY (campana_id) REFERENCES dbo.distintivo_campanas(id),
        CONSTRAINT FK_distintivo_entregas_distintivo_validaciones
            FOREIGN KEY (validacion_id) REFERENCES dbo.distintivo_validaciones(id),
        CONSTRAINT FK_distintivo_entregas_distintivo_firmas_remotas
            FOREIGN KEY (firma_remota_id) REFERENCES dbo.distintivo_firmas_remotas(id),
        CONSTRAINT FK_distintivo_entregas_usuario_entrega
            FOREIGN KEY (entregado_por) REFERENCES dbo.usuarios(id),
        CONSTRAINT FK_distintivo_entregas_usuario_anula
            FOREIGN KEY (anulado_por) REFERENCES dbo.usuarios(id)
    );

    -- Un colegiado solo puede recibir 1 entrega activa (ENTREGADO) por campaña
    CREATE UNIQUE INDEX UX_distintivo_entregas_campana_colegiado
        ON dbo.distintivo_entregas (campana_id, colegiado_id)
        WHERE estado = 'ENTREGADO';

    CREATE INDEX IX_distintivo_entregas_filtros
        ON dbo.distintivo_entregas (estado, fecha_entrega DESC, condicion_colegiado);
    CREATE INDEX IX_distintivo_entregas_dni_cip
        ON dbo.distintivo_entregas (dni, cip);
    CREATE INDEX IX_distintivo_entregas_usuario
        ON dbo.distintivo_entregas (entregado_por, fecha_entrega DESC);
END
GO

-- 1.5 Detalle de Ítems Entregados del Distintivo (Morral, Calendario y Beca Tarjeta QR)
IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.distintivo_entrega_items') AND type = 'U')
BEGIN
    CREATE TABLE dbo.distintivo_entrega_items (
        id                INT IDENTITY(1,1) NOT NULL,
        entrega_id        INT               NOT NULL,
        tipo_item         VARCHAR(30)       NOT NULL,
        nombre_item       NVARCHAR(120)     NOT NULL,
        entregado         BIT               NOT NULL CONSTRAINT DF_dist_item_ent DEFAULT (1),
        cantidad          INT               NOT NULL CONSTRAINT DF_dist_item_cant DEFAULT (1),
        codigo_referencia VARCHAR(120)      NULL,
        observacion       NVARCHAR(300)     NULL,
        created_at        DATETIME2         NOT NULL CONSTRAINT DF_dist_item_created DEFAULT (GETDATE()),
        updated_at        DATETIME2         NOT NULL CONSTRAINT DF_dist_item_updated DEFAULT (GETDATE()),

        CONSTRAINT PK_distintivo_entrega_items PRIMARY KEY CLUSTERED (id),
        CONSTRAINT UQ_distintivo_entrega_item_tipo UNIQUE (entrega_id, tipo_item),
        CONSTRAINT CK_distintivo_item_tipo CHECK (tipo_item IN ('MORRAL', 'CALENDARIO', 'BECA_TARJETA_QR')),
        CONSTRAINT CK_distintivo_item_cant CHECK (cantidad > 0),
        CONSTRAINT FK_distintivo_entrega_items_distintivo_entregas
            FOREIGN KEY (entrega_id) REFERENCES dbo.distintivo_entregas(id) ON DELETE CASCADE
    );

    CREATE INDEX IX_distintivo_entrega_items_entrega ON dbo.distintivo_entrega_items (entrega_id);
END
GO

-- 1.6 Auditoría y Estado de Notificaciones (Correo SMTP y WhatsApp Web)
IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.distintivo_notificaciones') AND type = 'U')
BEGIN
    CREATE TABLE dbo.distintivo_notificaciones (
        id              INT IDENTITY(1,1) NOT NULL,
        entrega_id      INT               NULL,
        validacion_id   INT               NULL,
        canal           VARCHAR(20)       NOT NULL,
        tipo_evento     VARCHAR(40)       NOT NULL,
        destinatario    VARCHAR(255)      NOT NULL,
        asunto          NVARCHAR(255)     NULL,
        mensaje_resumen NVARCHAR(1000)    NULL,
        whatsapp_url    NVARCHAR(2000)    NULL,
        estado          VARCHAR(20)       NOT NULL CONSTRAINT DF_dist_notif_estado DEFAULT ('PENDIENTE'),
        intentos        INT               NOT NULL CONSTRAINT DF_dist_notif_intentos DEFAULT (1),
        ultimo_error    NVARCHAR(1000)    NULL,
        enviado_at      DATETIME2         NULL,
        enviado_por     UNIQUEIDENTIFIER  NULL,
        created_at      DATETIME2         NOT NULL CONSTRAINT DF_dist_notif_created DEFAULT (GETDATE()),
        updated_at      DATETIME2         NOT NULL CONSTRAINT DF_dist_notif_updated DEFAULT (GETDATE()),

        CONSTRAINT PK_distintivo_notificaciones PRIMARY KEY CLUSTERED (id),
        CONSTRAINT CK_distintivo_notif_canal CHECK (canal IN ('EMAIL', 'WHATSAPP')),
        CONSTRAINT CK_distintivo_notif_evento CHECK (tipo_evento IN ('CONFIRMACION_ENTREGA', 'ENLACE_FIRMA', 'ALERTA_VALIDACION')),
        CONSTRAINT CK_distintivo_notif_estado CHECK (estado IN ('PENDIENTE', 'ENVIADO', 'FALLIDO')),
        CONSTRAINT FK_distintivo_notificaciones_distintivo_entregas
            FOREIGN KEY (entrega_id) REFERENCES dbo.distintivo_entregas(id) ON DELETE CASCADE,
        CONSTRAINT FK_distintivo_notificaciones_distintivo_validaciones
            FOREIGN KEY (validacion_id) REFERENCES dbo.distintivo_validaciones(id),
        CONSTRAINT FK_distintivo_notificaciones_usuarios
            FOREIGN KEY (enviado_por) REFERENCES dbo.usuarios(id)
    );

    CREATE INDEX IX_distintivo_notif_entrega ON dbo.distintivo_notificaciones (entrega_id, canal, created_at DESC);
    CREATE INDEX IX_distintivo_notif_estado ON dbo.distintivo_notificaciones (canal, estado, created_at DESC);
END
GO

-- ==============================================================================
-- 2. DATOS SEMILLA (CAMPAÑA 2026, SECUENCIA Y ROLES — TODOS MENOS DIRECTORIO)
-- ==============================================================================

IF NOT EXISTS (SELECT 1 FROM dbo.distintivo_campanas WHERE codigo = 'DIST-2026')
BEGIN
    INSERT INTO dbo.distintivo_campanas (codigo, nombre, fecha_corte_ordinario, cuota_mensual_ref, descripcion, activo)
    VALUES (
        'DIST-2026',
        N'Distintivo Institucional CIP Cusco 2026',
        '2026-11-01',
        22.00,
        N'Entrega de kit institucional (Morral, Calendario y Tarjeta física de Beca con QR) para colegiados ordinarios al día hasta noviembre 2026 y vitalicios.',
        1
    );
END
GO

IF EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.almacen_secuencias') AND type = 'U')
BEGIN
    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_secuencias WHERE clave = 'DISTINTIVO')
    BEGIN
        INSERT INTO dbo.almacen_secuencias (clave, prefijo, ultimo_numero, longitud_correlativo)
        VALUES ('DISTINTIVO', 'DST', 0, 6);
    END
END
GO

-- Habilitar módulo "distintivo" a TODOS los roles activos excepto DIRECTORIO y SISTEMA_PORTAL
IF EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.roles') AND type = 'U')
BEGIN
    UPDATE dbo.roles
    SET modulos = CASE
            WHEN LTRIM(RTRIM(modulos)) = '[]' THEN '["distintivo"]'
            ELSE REPLACE(modulos, ']', ',"distintivo"]')
        END,
        updated_at = GETDATE()
    WHERE activo = 1
      AND id NOT IN ('DIRECTORIO', 'SISTEMA_PORTAL')
      AND modulos NOT LIKE '%"distintivo"%';
END
GO
