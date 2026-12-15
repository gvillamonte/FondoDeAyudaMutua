-- ==============================================================================
-- MIGRACIÓN 044: Módulo Almacén — Submódulo Ingresos de Almacén (Stock y Reportes)
-- Base de datos: DBCIPBeneficios (SQL Server)
-- Estándares:
--   - PK numérica INT IDENTITY(1,1) en todas las tablas nuevas
--   - Normalización estricta 3FN: almacen_tipos_ingreso, almacen_origenes_ingreso,
--     almacen_ingresos (cabecera), almacen_ingreso_detalles (líneas),
--     almacen_ingreso_adjuntos (documentos escaneados / fotos)
--   - Integración nativa con almacen_stock y almacen_movimientos (Kardex)
--   - Confirmación y anulación atómicas (XACT_ABORT ON + UPDLOCK, HOLDLOCK)
--   - Trazabilidad completa (creado_por, recibido_por, confirmado_por, anulado_por)
-- Idempotente: puede re-ejecutarse múltiples veces sin error.
-- ==============================================================================

USE DBCIPBeneficios;
GO

SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

-- ==============================================================================
-- 1. EXTENSIÓN CONTROLADA DE KARDEX (permitir REVERSION_INGRESO)
-- ==============================================================================

IF EXISTS (
    SELECT 1
    FROM sys.check_constraints
    WHERE name = 'CK_almacen_mov_tipo'
      AND parent_object_id = OBJECT_ID('dbo.almacen_movimientos')
)
BEGIN
    DECLARE @ckDef NVARCHAR(MAX);
    SELECT @ckDef = definition
    FROM sys.check_constraints
    WHERE name = 'CK_almacen_mov_tipo'
      AND parent_object_id = OBJECT_ID('dbo.almacen_movimientos');

    IF @ckDef NOT LIKE '%REVERSION_INGRESO%'
    BEGIN
        ALTER TABLE dbo.almacen_movimientos DROP CONSTRAINT CK_almacen_mov_tipo;
        ALTER TABLE dbo.almacen_movimientos ADD
            CONSTRAINT CK_almacen_mov_tipo CHECK (
                tipo_movimiento IN ('INGRESO', 'SALIDA', 'MERMA', 'REVERSION_MERMA', 'REVERSION_INGRESO', 'AJUSTE')
            );
    END
END
GO

-- ==============================================================================
-- 2. TABLAS NORMALIZADAS (3FN)
-- ==============================================================================

-- 2.1 Catálogo: Tipos de Ingreso
IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.almacen_tipos_ingreso') AND type = 'U')
BEGIN
    CREATE TABLE dbo.almacen_tipos_ingreso (
        id                INT IDENTITY(1,1) NOT NULL,
        codigo            VARCHAR(30)       NOT NULL,
        nombre            NVARCHAR(120)     NOT NULL,
        requiere_documento BIT              NOT NULL CONSTRAINT DF_almacen_ti_req_doc DEFAULT (0),
        descripcion       NVARCHAR(400)     NULL,
        activo            BIT               NOT NULL CONSTRAINT DF_almacen_ti_activo DEFAULT (1),
        created_at        DATETIME2         NOT NULL CONSTRAINT DF_almacen_ti_created DEFAULT (GETDATE()),
        updated_at        DATETIME2         NOT NULL CONSTRAINT DF_almacen_ti_updated DEFAULT (GETDATE()),

        CONSTRAINT PK_almacen_tipos_ingreso PRIMARY KEY CLUSTERED (id),
        CONSTRAINT UQ_almacen_tipos_ingreso_codigo UNIQUE (codigo),
        CONSTRAINT UQ_almacen_tipos_ingreso_nombre UNIQUE (nombre)
    );
    CREATE INDEX IX_almacen_tipos_ingreso_activo ON dbo.almacen_tipos_ingreso (activo, id);
END
GO

-- 2.2 Catálogo: Orígenes de Ingreso
IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.almacen_origenes_ingreso') AND type = 'U')
BEGIN
    CREATE TABLE dbo.almacen_origenes_ingreso (
        id               INT IDENTITY(1,1) NOT NULL,
        codigo           VARCHAR(30)       NOT NULL,
        nombre           NVARCHAR(120)     NOT NULL,
        requiere_entidad BIT               NOT NULL CONSTRAINT DF_almacen_oi_req_ent DEFAULT (0),
        descripcion      NVARCHAR(400)     NULL,
        activo           BIT               NOT NULL CONSTRAINT DF_almacen_oi_activo DEFAULT (1),
        created_at       DATETIME2         NOT NULL CONSTRAINT DF_almacen_oi_created DEFAULT (GETDATE()),
        updated_at       DATETIME2         NOT NULL CONSTRAINT DF_almacen_oi_updated DEFAULT (GETDATE()),

        CONSTRAINT PK_almacen_origenes_ingreso PRIMARY KEY CLUSTERED (id),
        CONSTRAINT UQ_almacen_origenes_ingreso_codigo UNIQUE (codigo),
        CONSTRAINT UQ_almacen_origenes_ingreso_nombre UNIQUE (nombre)
    );
    CREATE INDEX IX_almacen_origenes_ingreso_activo ON dbo.almacen_origenes_ingreso (activo, id);
END
GO

-- 2.3 Cabecera: Ingresos de Almacén
IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.almacen_ingresos') AND type = 'U')
BEGIN
    CREATE TABLE dbo.almacen_ingresos (
        id                   INT IDENTITY(1,1) NOT NULL,
        codigo               VARCHAR(30)       NOT NULL,
        almacen_id           INT               NOT NULL,
        fecha_recepcion      DATETIME2         NOT NULL CONSTRAINT DF_almacen_ing_fecha DEFAULT (GETDATE()),
        recibido_por         UNIQUEIDENTIFIER  NULL,
        tipo_ingreso_id      INT               NOT NULL,
        origen_ingreso_id    INT               NOT NULL,
        entidad_origen       NVARCHAR(200)     NULL,
        entidad_documento    VARCHAR(30)       NULL,
        tipo_documento       VARCHAR(30)       NULL,
        numero_documento     NVARCHAR(100)     NULL,
        llego_documento      BIT               NOT NULL CONSTRAINT DF_almacen_ing_llego_doc DEFAULT (1),
        motivo_sin_documento NVARCHAR(500)     NULL,
        observaciones        NVARCHAR(1000)    NULL,
        estado               VARCHAR(20)       NOT NULL CONSTRAINT DF_almacen_ing_estado DEFAULT ('BORRADOR'),
        motivo_anulacion     NVARCHAR(500)     NULL,
        creado_por           UNIQUEIDENTIFIER  NULL,
        confirmado_por       UNIQUEIDENTIFIER  NULL,
        confirmado_at        DATETIME2         NULL,
        anulado_por          UNIQUEIDENTIFIER  NULL,
        anulado_at           DATETIME2         NULL,
        created_at           DATETIME2         NOT NULL CONSTRAINT DF_almacen_ing_created DEFAULT (GETDATE()),
        updated_at           DATETIME2         NOT NULL CONSTRAINT DF_almacen_ing_updated DEFAULT (GETDATE()),

        CONSTRAINT PK_almacen_ingresos PRIMARY KEY CLUSTERED (id),
        CONSTRAINT UQ_almacen_ingresos_codigo UNIQUE (codigo),
        CONSTRAINT CK_almacen_ingresos_estado CHECK (estado IN ('BORRADOR', 'CONFIRMADO', 'ANULADO')),
        CONSTRAINT CK_almacen_ingresos_tipo_doc CHECK (
            tipo_documento IS NULL OR tipo_documento IN (
                'FACTURA', 'BOLETA', 'GUIA_REMISION', 'ORDEN_COMPRA', 'RECIBO', 'NOTA_CREDITO', 'OTRO'
            )
        ),
        CONSTRAINT FK_almacen_ingresos_almacen_ubicaciones
            FOREIGN KEY (almacen_id) REFERENCES dbo.almacen_ubicaciones(id),
        CONSTRAINT FK_almacen_ingresos_almacen_tipos_ingreso
            FOREIGN KEY (tipo_ingreso_id) REFERENCES dbo.almacen_tipos_ingreso(id),
        CONSTRAINT FK_almacen_ingresos_almacen_origenes_ingreso
            FOREIGN KEY (origen_ingreso_id) REFERENCES dbo.almacen_origenes_ingreso(id),
        CONSTRAINT FK_almacen_ingresos_usuario_receptor
            FOREIGN KEY (recibido_por) REFERENCES dbo.usuarios(id),
        CONSTRAINT FK_almacen_ingresos_usuario_creador
            FOREIGN KEY (creado_por) REFERENCES dbo.usuarios(id),
        CONSTRAINT FK_almacen_ingresos_usuario_confirma
            FOREIGN KEY (confirmado_por) REFERENCES dbo.usuarios(id),
        CONSTRAINT FK_almacen_ingresos_usuario_anula
            FOREIGN KEY (anulado_por) REFERENCES dbo.usuarios(id)
    );

    CREATE INDEX IX_almacen_ingresos_filtros
        ON dbo.almacen_ingresos (estado, fecha_recepcion DESC, almacen_id, tipo_ingreso_id, origen_ingreso_id);
    CREATE INDEX IX_almacen_ingresos_receptor ON dbo.almacen_ingresos (recibido_por, fecha_recepcion DESC);
    CREATE INDEX IX_almacen_ingresos_documento ON dbo.almacen_ingresos (numero_documento);
END
GO

-- 2.4 Detalle: Líneas de Producto por Ingreso
IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.almacen_ingreso_detalles') AND type = 'U')
BEGIN
    CREATE TABLE dbo.almacen_ingreso_detalles (
        id                      INT IDENTITY(1,1) NOT NULL,
        ingreso_id              INT               NOT NULL,
        producto_id             INT               NOT NULL,
        unidad_medida_id        INT               NOT NULL,
        cantidad                DECIMAL(14,4)     NOT NULL,
        factor_conversion       DECIMAL(14,4)     NOT NULL,
        cantidad_base           DECIMAL(14,4)     NOT NULL,
        costo_unitario          DECIMAL(14,4)     NULL,
        subtotal_costo          DECIMAL(14,2)     NULL,
        lote                    VARCHAR(80)       NULL,
        numero_serie            VARCHAR(80)       NULL,
        fecha_vencimiento       DATE              NULL,
        observacion             NVARCHAR(500)     NULL,
        movimiento_ingreso_id   INT               NULL,
        movimiento_reversion_id INT               NULL,
        created_at              DATETIME2         NOT NULL CONSTRAINT DF_almacen_ing_det_created DEFAULT (GETDATE()),
        updated_at              DATETIME2         NOT NULL CONSTRAINT DF_almacen_ing_det_updated DEFAULT (GETDATE()),

        CONSTRAINT PK_almacen_ingreso_detalles PRIMARY KEY CLUSTERED (id),
        CONSTRAINT CK_almacen_ing_det_cant CHECK (cantidad > 0 AND factor_conversion > 0 AND cantidad_base > 0),
        CONSTRAINT CK_almacen_ing_det_costo CHECK (
            (costo_unitario IS NULL OR costo_unitario >= 0) AND
            (subtotal_costo IS NULL OR subtotal_costo >= 0)
        ),
        CONSTRAINT FK_almacen_ingreso_detalles_almacen_ingresos
            FOREIGN KEY (ingreso_id) REFERENCES dbo.almacen_ingresos(id) ON DELETE CASCADE,
        CONSTRAINT FK_almacen_ingreso_detalles_almacen_productos
            FOREIGN KEY (producto_id) REFERENCES dbo.almacen_productos(id),
        CONSTRAINT FK_almacen_ingreso_detalles_sunat_unidades_medida
            FOREIGN KEY (unidad_medida_id) REFERENCES dbo.sunat_unidades_medida(id),
        CONSTRAINT FK_almacen_ingreso_detalles_mov_ingreso
            FOREIGN KEY (movimiento_ingreso_id) REFERENCES dbo.almacen_movimientos(id),
        CONSTRAINT FK_almacen_ingreso_detalles_mov_reversion
            FOREIGN KEY (movimiento_reversion_id) REFERENCES dbo.almacen_movimientos(id)
    );

    CREATE INDEX IX_almacen_ing_det_ingreso ON dbo.almacen_ingreso_detalles (ingreso_id);
    CREATE INDEX IX_almacen_ing_det_producto ON dbo.almacen_ingreso_detalles (producto_id, ingreso_id);
END
GO

-- 2.5 Adjuntos: Documentos Escaneados / Fotos de Respaldo
IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.almacen_ingreso_adjuntos') AND type = 'U')
BEGIN
    CREATE TABLE dbo.almacen_ingreso_adjuntos (
        id               INT IDENTITY(1,1) NOT NULL,
        ingreso_id       INT               NOT NULL,
        nombre_archivo   NVARCHAR(255)     NOT NULL,
        mime_type        VARCHAR(100)      NOT NULL,
        tamano_bytes     INT               NOT NULL,
        contenido_base64 NVARCHAR(MAX)     NOT NULL,
        descripcion      NVARCHAR(300)     NULL,
        subido_por       UNIQUEIDENTIFIER  NULL,
        created_at       DATETIME2         NOT NULL CONSTRAINT DF_almacen_ing_adj_created DEFAULT (GETDATE()),
        updated_at       DATETIME2         NOT NULL CONSTRAINT DF_almacen_ing_adj_updated DEFAULT (GETDATE()),

        CONSTRAINT PK_almacen_ingreso_adjuntos PRIMARY KEY CLUSTERED (id),
        CONSTRAINT CK_almacen_ing_adj_tamano CHECK (tamano_bytes > 0),
        CONSTRAINT FK_almacen_ingreso_adjuntos_almacen_ingresos
            FOREIGN KEY (ingreso_id) REFERENCES dbo.almacen_ingresos(id) ON DELETE CASCADE,
        CONSTRAINT FK_almacen_ingreso_adjuntos_usuarios
            FOREIGN KEY (subido_por) REFERENCES dbo.usuarios(id)
    );

    CREATE INDEX IX_almacen_ing_adj_ingreso ON dbo.almacen_ingreso_adjuntos (ingreso_id);
END
GO

-- ==============================================================================
-- 3. DATOS SEMILLA (CATÁLOGOS, SECUENCIA Y ROLES)
-- ==============================================================================

;WITH SeedTiposIngreso AS (
    SELECT 'CON_DOCUMENTO' AS codigo, N'Con documento'  AS nombre, CAST(1 AS BIT) AS requiere_documento, N'Ingreso respaldado por factura, boleta, guía de remisión u orden de compra' AS descripcion UNION ALL
    SELECT 'COMPRA_RAPIDA',           N'Compra rápida',            CAST(0 AS BIT),                       N'Adquisición directa o de caja chica, con o sin comprobante inmediato' UNION ALL
    SELECT 'OTRO',                    N'Otro ingreso',             CAST(0 AS BIT),                       N'Otro tipo de recepción (donación, regularización, traslado u otros)'
)
INSERT INTO dbo.almacen_tipos_ingreso (codigo, nombre, requiere_documento, descripcion)
SELECT s.codigo, s.nombre, s.requiere_documento, s.descripcion
FROM SeedTiposIngreso s
WHERE NOT EXISTS (SELECT 1 FROM dbo.almacen_tipos_ingreso t WHERE t.codigo = s.codigo);
GO

;WITH SeedOrigenesIngreso AS (
    SELECT 'PROVEEDOR'     AS codigo, N'Proveedor'     AS nombre, CAST(1 AS BIT) AS requiere_entidad, N'Mercadería o suministros entregados por un proveedor comercial' AS descripcion UNION ALL
    SELECT 'CLIENTE',                 N'Cliente',                 CAST(1 AS BIT),                     N'Bienes recibidos desde un cliente o colegiado' UNION ALL
    SELECT 'TRANSFERENCIA',           N'Transferencia',           CAST(0 AS BIT),                     N'Traslado interno desde otra sede, local o almacén institucional' UNION ALL
    SELECT 'DEVOLUCION',              N'Devolución',              CAST(0 AS BIT),                     N'Reingreso de productos devueltos por un área, evento o proveedor' UNION ALL
    SELECT 'AJUSTE',                  N'Ajuste',                  CAST(0 AS BIT),                     N'Regularización por inventario físico o sobrante verificado' UNION ALL
    SELECT 'OTRO',                    N'Otro origen',             CAST(0 AS BIT),                     N'Otra procedencia detallada en observaciones'
)
INSERT INTO dbo.almacen_origenes_ingreso (codigo, nombre, requiere_entidad, descripcion)
SELECT s.codigo, s.nombre, s.requiere_entidad, s.descripcion
FROM SeedOrigenesIngreso s
WHERE NOT EXISTS (SELECT 1 FROM dbo.almacen_origenes_ingreso t WHERE t.codigo = s.codigo);
GO

IF NOT EXISTS (SELECT 1 FROM dbo.almacen_secuencias WHERE clave = 'INGRESO')
BEGIN
    INSERT INTO dbo.almacen_secuencias (clave, prefijo, ultimo_numero, longitud_correlativo)
    VALUES ('INGRESO', 'ING', 0, 6);
END
GO

-- Habilitar submódulo almacen/ingresos al rol ALMACENERO si existe
IF EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.roles') AND type = 'U')
BEGIN
    UPDATE dbo.roles
    SET modulos = REPLACE(modulos, ']', ',"almacen/ingresos"]'),
        updated_at = GETDATE()
    WHERE id = 'ALMACENERO'
      AND modulos NOT LIKE '%"almacen/ingresos"%';
END
GO

-- ==============================================================================
-- 4. PROCEDIMIENTOS ALMACENADOS DE INGRESOS DE ALMACÉN
-- ==============================================================================

-- 4.1 Catálogos para Ingresos (Almacenes, Tipos, Orígenes y Usuarios activos en 1 viaje)
CREATE OR ALTER PROCEDURE dbo.sp_almacen_listar_catalogos_ingresos
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
        ISNULL((
            SELECT id, codigo, nombre, tipo, direccion, responsable
            FROM dbo.almacen_ubicaciones
            WHERE activo = 1
            ORDER BY id ASC
            FOR JSON PATH
        ), '[]') AS almacenes_json,
        ISNULL((
            SELECT id, codigo, nombre, requiere_documento AS requiereDocumento, descripcion
            FROM dbo.almacen_tipos_ingreso
            WHERE activo = 1
            ORDER BY id ASC
            FOR JSON PATH
        ), '[]') AS tipos_ingreso_json,
        ISNULL((
            SELECT id, codigo, nombre, requiere_entidad AS requiereEntidad, descripcion
            FROM dbo.almacen_origenes_ingreso
            WHERE activo = 1
            ORDER BY id ASC
            FOR JSON PATH
        ), '[]') AS origenes_ingreso_json,
        ISNULL((
            SELECT
                CAST(id AS NVARCHAR(36)) AS id,
                username,
                nombre_completo AS nombreCompleto,
                rol
            FROM dbo.usuarios
            WHERE activo = 1
            ORDER BY nombre_completo ASC
            FOR JSON PATH
        ), '[]') AS usuarios_json;
END
GO

-- 4.2 Obtener Detalle Completo de un Ingreso (Cabecera + Detalles + Adjuntos metadata + Kardex)
CREATE OR ALTER PROCEDURE dbo.sp_almacen_obtener_ingreso_detalle
    @ingreso_id INT
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
        i.id,
        i.codigo,
        i.almacen_id,
        al.codigo AS almacen_codigo,
        al.nombre AS almacen_nombre,
        i.fecha_recepcion,
        CAST(i.recibido_por AS NVARCHAR(36)) AS recibido_por,
        urec.nombre_completo AS recibido_por_nombre,
        i.tipo_ingreso_id,
        ti.codigo AS tipo_ingreso_codigo,
        ti.nombre AS tipo_ingreso_nombre,
        ti.requiere_documento AS tipo_requiere_documento,
        i.origen_ingreso_id,
        oi.codigo AS origen_ingreso_codigo,
        oi.nombre AS origen_ingreso_nombre,
        oi.requiere_entidad AS origen_requiere_entidad,
        i.entidad_origen,
        i.entidad_documento,
        i.tipo_documento,
        i.numero_documento,
        i.llego_documento,
        i.motivo_sin_documento,
        i.observaciones,
        i.estado,
        i.motivo_anulacion,
        CAST(i.creado_por AS NVARCHAR(36)) AS creado_por,
        ucre.nombre_completo AS creado_por_nombre,
        CAST(i.confirmado_por AS NVARCHAR(36)) AS confirmado_por,
        ucon.nombre_completo AS confirmado_por_nombre,
        i.confirmado_at,
        CAST(i.anulado_por AS NVARCHAR(36)) AS anulado_por,
        uanu.nombre_completo AS anulado_por_nombre,
        i.anulado_at,
        i.created_at,
        i.updated_at,
        ISNULL((
            SELECT
                d.id,
                d.producto_id AS productoId,
                p.codigo AS productoCodigo,
                p.codigo_barras AS productoCodigoBarras,
                p.nombre AS productoNombre,
                p.activo AS productoActivo,
                d.unidad_medida_id AS unidadMedidaId,
                um.codigo_sunat AS unidadCodigo,
                um.nombre AS unidadNombre,
                um.abreviatura AS unidadAbreviatura,
                ub.codigo_sunat AS unidadBaseCodigo,
                ub.abreviatura AS unidadBaseAbreviatura,
                d.cantidad,
                d.factor_conversion AS factorConversion,
                d.cantidad_base AS cantidadBase,
                d.costo_unitario AS costoUnitario,
                d.subtotal_costo AS subtotalCosto,
                d.lote,
                d.numero_serie AS numeroSerie,
                CONVERT(VARCHAR(10), d.fecha_vencimiento, 23) AS fechaVencimiento,
                d.observacion,
                d.movimiento_ingreso_id AS movimientoIngresoId,
                d.movimiento_reversion_id AS movimientoReversionId,
                ISNULL(st.stock_actual, 0) AS stockActualAlmacen
            FROM dbo.almacen_ingreso_detalles d
            INNER JOIN dbo.almacen_productos p ON p.id = d.producto_id
            INNER JOIN dbo.sunat_unidades_medida um ON um.id = d.unidad_medida_id
            INNER JOIN dbo.sunat_unidades_medida ub ON ub.id = p.unidad_base_id
            LEFT JOIN dbo.almacen_stock st ON st.almacen_id = i.almacen_id AND st.producto_id = d.producto_id
            WHERE d.ingreso_id = i.id
            ORDER BY d.id ASC
            FOR JSON PATH
        ), '[]') AS detalles_json,
        ISNULL((
            SELECT
                a.id,
                a.nombre_archivo AS nombreArchivo,
                a.mime_type AS mimeType,
                a.tamano_bytes AS tamanoBytes,
                a.descripcion,
                CAST(a.subido_por AS NVARCHAR(36)) AS subidoPor,
                usub.nombre_completo AS subidoPorNombre,
                a.created_at AS createdAt
            FROM dbo.almacen_ingreso_adjuntos a
            LEFT JOIN dbo.usuarios usub ON usub.id = a.subido_por
            WHERE a.ingreso_id = i.id
            ORDER BY a.id ASC
            FOR JSON PATH
        ), '[]') AS adjuntos_json,
        ISNULL((
            SELECT
                mv.id,
                mv.producto_id AS productoId,
                p.codigo AS productoCodigo,
                p.nombre AS productoNombre,
                mv.tipo_movimiento AS tipoMovimiento,
                mv.referencia_tipo AS referenciaTipo,
                mv.referencia_id AS referenciaId,
                mv.cantidad_movimiento AS cantidadMovimiento,
                umv.codigo_sunat AS unidadCodigo,
                umv.abreviatura AS unidadAbreviatura,
                ubv.abreviatura AS unidadBaseAbreviatura,
                mv.factor_conversion AS factorConversion,
                mv.cantidad_base AS cantidadBase,
                mv.variacion_stock AS variacionStock,
                mv.stock_anterior AS stockAnterior,
                mv.stock_posterior AS stockPosterior,
                mv.observacion,
                CAST(mv.usuario_id AS NVARCHAR(36)) AS usuarioId,
                umov.nombre_completo AS usuarioNombre,
                mv.created_at AS createdAt
            FROM dbo.almacen_movimientos mv
            INNER JOIN dbo.almacen_productos p ON p.id = mv.producto_id
            INNER JOIN dbo.sunat_unidades_medida umv ON umv.id = mv.unidad_medida_id
            INNER JOIN dbo.sunat_unidades_medida ubv ON ubv.id = p.unidad_base_id
            LEFT JOIN dbo.usuarios umov ON umov.id = mv.usuario_id
            WHERE mv.referencia_tipo = 'INGRESO_ALMACEN'
              AND mv.referencia_id = i.id
            ORDER BY mv.id ASC
            FOR JSON PATH
        ), '[]') AS movimientos_json
    FROM dbo.almacen_ingresos i
    INNER JOIN dbo.almacen_ubicaciones al ON al.id = i.almacen_id
    INNER JOIN dbo.almacen_tipos_ingreso ti ON ti.id = i.tipo_ingreso_id
    INNER JOIN dbo.almacen_origenes_ingreso oi ON oi.id = i.origen_ingreso_id
    LEFT JOIN dbo.usuarios urec ON urec.id = i.recibido_por
    LEFT JOIN dbo.usuarios ucre ON ucre.id = i.creado_por
    LEFT JOIN dbo.usuarios ucon ON ucon.id = i.confirmado_por
    LEFT JOIN dbo.usuarios uanu ON uanu.id = i.anulado_por
    WHERE i.id = @ingreso_id;
END
GO

-- 4.3 Confirmar Ingreso (ATÓMICO: valida productos/documento, actualiza almacen_stock, genera Kardex INGRESO)
CREATE OR ALTER PROCEDURE dbo.sp_almacen_confirmar_ingreso
    @ingreso_id INT,
    @usuario_id NVARCHAR(36) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @tran_propia BIT = 0;
    IF @@TRANCOUNT = 0
    BEGIN
        BEGIN TRANSACTION;
        SET @tran_propia = 1;
    END

    BEGIN TRY
        DECLARE @almacen_id INT, @estado VARCHAR(20), @codigo_ingreso VARCHAR(30),
                @tipo_ingreso_id INT, @origen_ingreso_id INT,
                @llego_documento BIT, @numero_documento NVARCHAR(100),
                @motivo_sin_documento NVARCHAR(500), @entidad_origen NVARCHAR(200),
                @requiere_documento BIT, @requiere_entidad BIT,
                @tipo_nombre NVARCHAR(120), @origen_nombre NVARCHAR(120);

        SELECT
            @almacen_id = i.almacen_id,
            @estado = i.estado,
            @codigo_ingreso = i.codigo,
            @tipo_ingreso_id = i.tipo_ingreso_id,
            @origen_ingreso_id = i.origen_ingreso_id,
            @llego_documento = i.llego_documento,
            @numero_documento = i.numero_documento,
            @motivo_sin_documento = i.motivo_sin_documento,
            @entidad_origen = i.entidad_origen,
            @requiere_documento = ti.requiere_documento,
            @tipo_nombre = ti.nombre,
            @requiere_entidad = oi.requiere_entidad,
            @origen_nombre = oi.nombre
        FROM dbo.almacen_ingresos i WITH (UPDLOCK, HOLDLOCK)
        INNER JOIN dbo.almacen_tipos_ingreso ti ON ti.id = i.tipo_ingreso_id
        INNER JOIN dbo.almacen_origenes_ingreso oi ON oi.id = i.origen_ingreso_id
        WHERE i.id = @ingreso_id;

        IF @estado IS NULL
            THROW 51111, N'El ingreso de almacén solicitado no existe.', 1;

        IF @estado <> 'BORRADOR'
        BEGIN
            DECLARE @msg_est NVARCHAR(300) = N'Solo se pueden confirmar ingresos en estado BORRADOR (estado actual: ' + @estado + N').';
            THROW 51112, @msg_est, 1;
        END

        IF NOT EXISTS (SELECT 1 FROM dbo.almacen_ubicaciones WHERE id = @almacen_id AND activo = 1)
            THROW 51100, N'El almacén de destino no existe o se encuentra inactivo.', 1;

        IF NOT EXISTS (SELECT 1 FROM dbo.almacen_ingreso_detalles WHERE ingreso_id = @ingreso_id)
            THROW 51104, N'No se puede confirmar un ingreso sin al menos un producto registrado.', 1;

        -- Validación documental cuando el tipo de ingreso exige respaldo
        DECLARE @tiene_adjuntos BIT = CASE
            WHEN EXISTS (SELECT 1 FROM dbo.almacen_ingreso_adjuntos WHERE ingreso_id = @ingreso_id) THEN 1
            ELSE 0
        END;

        IF @requiere_documento = 1
        BEGIN
            IF @llego_documento = 0
            BEGIN
                DECLARE @msg_doc1 NVARCHAR(350) = N'El tipo de ingreso "' + @tipo_nombre + N'" requiere documento de respaldo. Si ingresó sin documento, cambie el tipo de ingreso (por ejemplo, Compra rápida u Otro).';
                THROW 51109, @msg_doc1, 1;
            END

            IF LEN(LTRIM(RTRIM(ISNULL(@numero_documento, '')))) = 0 AND @tiene_adjuntos = 0
            BEGIN
                DECLARE @msg_doc2 NVARCHAR(350) = N'El tipo de ingreso "' + @tipo_nombre + N'" exige registrar el número de documento/referencia o adjuntar un archivo escaneado/foto.';
                THROW 51109, @msg_doc2, 1;
            END
        END

        IF @llego_documento = 0 AND LEN(LTRIM(RTRIM(ISNULL(@motivo_sin_documento, '')))) < 3
            THROW 51110, N'Cuando no llegó documento de respaldo, debe indicar el motivo (mínimo 3 caracteres).', 1;

        IF @requiere_entidad = 1 AND LEN(LTRIM(RTRIM(ISNULL(@entidad_origen, '')))) < 2
        BEGIN
            DECLARE @msg_ent NVARCHAR(300) = N'Para el origen "' + @origen_nombre + N'" debe especificar el nombre del proveedor o entidad de origen.';
            THROW 51102, @msg_ent, 1;
        END

        DECLARE @usuario_uid UNIQUEIDENTIFIER = TRY_CONVERT(UNIQUEIDENTIFIER, @usuario_id);
        IF @usuario_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE id = @usuario_uid)
            SET @usuario_uid = NULL;

        -- Recorrer líneas del detalle en orden determinístico (actualiza stock y genera Kardex INGRESO)
        DECLARE @det_id INT, @prod_id INT, @um_id INT, @cant DECIMAL(14,4),
                @factor DECIMAL(14,4), @cant_base DECIMAL(14,4), @det_obs NVARCHAR(500),
                @stock_ant DECIMAL(14,4), @stock_post DECIMAL(14,4), @mov_id INT;

        DECLARE cur_detalles CURSOR LOCAL FAST_FORWARD FOR
            SELECT id, producto_id, unidad_medida_id, cantidad, observacion
            FROM dbo.almacen_ingreso_detalles
            WHERE ingreso_id = @ingreso_id
            ORDER BY id ASC;

        OPEN cur_detalles;
        FETCH NEXT FROM cur_detalles INTO @det_id, @prod_id, @um_id, @cant, @det_obs;

        WHILE @@FETCH_STATUS = 0
        BEGIN
            IF @cant IS NULL OR @cant <= 0
            BEGIN
                CLOSE cur_detalles; DEALLOCATE cur_detalles;
                THROW 51107, N'Todas las cantidades recibidas deben ser estrictamente mayores a cero.', 1;
            END

            IF NOT EXISTS (SELECT 1 FROM dbo.almacen_productos WHERE id = @prod_id AND activo = 1)
            BEGIN
                CLOSE cur_detalles; DEALLOCATE cur_detalles;
                THROW 51105, N'Uno de los productos del detalle no existe o se encuentra dado de baja.', 1;
            END

            SET @factor = NULL;
            SELECT @factor = factor_conversion
            FROM dbo.almacen_producto_unidades
            WHERE producto_id = @prod_id AND unidad_medida_id = @um_id AND activo = 1;

            IF @factor IS NULL
            BEGIN
                CLOSE cur_detalles; DEALLOCATE cur_detalles;
                THROW 51106, N'Una unidad de medida del detalle ya no está configurada para el producto.', 1;
            END

            SET @cant_base = ROUND(@cant * @factor, 4);

            -- Bloqueo exclusivo por (almacen_id, producto_id)
            IF EXISTS (SELECT 1 FROM dbo.almacen_stock WITH (UPDLOCK, HOLDLOCK) WHERE almacen_id = @almacen_id AND producto_id = @prod_id)
            BEGIN
                SELECT @stock_ant = stock_actual
                FROM dbo.almacen_stock WITH (UPDLOCK, HOLDLOCK)
                WHERE almacen_id = @almacen_id AND producto_id = @prod_id;

                SET @stock_post = @stock_ant + @cant_base;

                UPDATE dbo.almacen_stock
                SET stock_actual = @stock_post, updated_at = GETDATE()
                WHERE almacen_id = @almacen_id AND producto_id = @prod_id;
            END
            ELSE
            BEGIN
                SET @stock_ant = 0;
                SET @stock_post = @cant_base;

                INSERT INTO dbo.almacen_stock (almacen_id, producto_id, stock_actual)
                VALUES (@almacen_id, @prod_id, @stock_post);
            END

            DECLARE @obs_kardex NVARCHAR(1000) = N'Ingreso ' + @codigo_ingreso + N' (' + @tipo_nombre + N' / ' + @origen_nombre + N')';
            IF LEN(LTRIM(RTRIM(ISNULL(@numero_documento, '')))) > 0
                SET @obs_kardex = @obs_kardex + N' Doc: ' + LTRIM(RTRIM(@numero_documento));
            IF LEN(LTRIM(RTRIM(ISNULL(@det_obs, '')))) > 0
                SET @obs_kardex = LEFT(@obs_kardex + N' — ' + LTRIM(RTRIM(@det_obs)), 1000);

            INSERT INTO dbo.almacen_movimientos (
                almacen_id, producto_id, tipo_movimiento, referencia_tipo, referencia_id,
                unidad_medida_id, cantidad_movimiento, factor_conversion, cantidad_base,
                variacion_stock, stock_anterior, stock_posterior, observacion, usuario_id
            )
            VALUES (
                @almacen_id, @prod_id, 'INGRESO', 'INGRESO_ALMACEN', @ingreso_id,
                @um_id, @cant, @factor, @cant_base,
                @cant_base, @stock_ant, @stock_post, @obs_kardex, @usuario_uid
            );

            SET @mov_id = SCOPE_IDENTITY();

            UPDATE dbo.almacen_ingreso_detalles
            SET factor_conversion = @factor,
                cantidad_base = @cant_base,
                movimiento_ingreso_id = @mov_id,
                updated_at = GETDATE()
            WHERE id = @det_id;

            FETCH NEXT FROM cur_detalles INTO @det_id, @prod_id, @um_id, @cant, @det_obs;
        END

        CLOSE cur_detalles;
        DEALLOCATE cur_detalles;

        UPDATE dbo.almacen_ingresos
        SET estado = 'CONFIRMADO',
            confirmado_por = @usuario_uid,
            confirmado_at = GETDATE(),
            updated_at = GETDATE()
        WHERE id = @ingreso_id;

        IF @tran_propia = 1
            COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF CURSOR_STATUS('local', 'cur_detalles') >= 0
        BEGIN
            CLOSE cur_detalles;
            DEALLOCATE cur_detalles;
        END
        IF @tran_propia = 1 AND XACT_STATE() <> 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH

    IF @tran_propia = 1
        EXEC dbo.sp_almacen_obtener_ingreso_detalle @ingreso_id = @ingreso_id;
END
GO

-- 4.4 Registrar Ingreso (Cabecera + Detalles JSON + Adjuntos JSON + Confirmación opcional atómica)
CREATE OR ALTER PROCEDURE dbo.sp_almacen_registrar_ingreso
    @almacen_id               INT,
    @fecha_recepcion          DATETIME2 = NULL,
    @recibido_por             NVARCHAR(36) = NULL,
    @tipo_ingreso_id          INT,
    @origen_ingreso_id        INT,
    @entidad_origen           NVARCHAR(200) = NULL,
    @entidad_documento        VARCHAR(30) = NULL,
    @tipo_documento           VARCHAR(30) = NULL,
    @numero_documento         NVARCHAR(100) = NULL,
    @llego_documento          BIT = 1,
    @motivo_sin_documento     NVARCHAR(500) = NULL,
    @observaciones            NVARCHAR(1000) = NULL,
    @detalles_json            NVARCHAR(MAX),
    @adjuntos_json            NVARCHAR(MAX) = NULL,
    @confirmar_inmediatamente BIT = 0,
    @usuario_id               NVARCHAR(36) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_ubicaciones WHERE id = @almacen_id AND activo = 1)
        THROW 51100, N'El almacén de destino seleccionado no existe o está inactivo.', 1;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_tipos_ingreso WHERE id = @tipo_ingreso_id AND activo = 1)
        THROW 51101, N'El tipo de ingreso seleccionado no existe o está inactivo.', 1;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_origenes_ingreso WHERE id = @origen_ingreso_id AND activo = 1)
        THROW 51102, N'El origen de ingreso seleccionado no existe o está inactivo.', 1;

    IF @detalles_json IS NULL OR ISJSON(@detalles_json) <> 1
        THROW 51104, N'El detalle de productos enviado es inválido.', 1;

    DECLARE @detalles TABLE (
        orden             INT IDENTITY(1,1),
        producto_id       INT,
        unidad_medida_id  INT,
        cantidad          DECIMAL(14,4),
        costo_unitario    DECIMAL(14,4),
        lote              VARCHAR(80),
        numero_serie      VARCHAR(80),
        fecha_vencimiento DATE,
        observacion       NVARCHAR(500)
    );

    INSERT INTO @detalles (producto_id, unidad_medida_id, cantidad, costo_unitario, lote, numero_serie, fecha_vencimiento, observacion)
    SELECT
        productoId,
        unidadMedidaId,
        cantidad,
        costoUnitario,
        NULLIF(LTRIM(RTRIM(lote)), ''),
        NULLIF(LTRIM(RTRIM(numeroSerie)), ''),
        TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(fechaVencimiento)), '')),
        NULLIF(LTRIM(RTRIM(observacion)), '')
    FROM OPENJSON(@detalles_json)
    WITH (
        productoId       INT            '$.productoId',
        unidadMedidaId   INT            '$.unidadMedidaId',
        cantidad         DECIMAL(14,4)  '$.cantidad',
        costoUnitario    DECIMAL(14,4)  '$.costoUnitario',
        lote             VARCHAR(80)    '$.lote',
        numeroSerie      VARCHAR(80)    '$.numeroSerie',
        fechaVencimiento VARCHAR(20)    '$.fechaVencimiento',
        observacion      NVARCHAR(500)  '$.observacion'
    );

    IF NOT EXISTS (SELECT 1 FROM @detalles)
        THROW 51104, N'Debe agregar al menos un producto al ingreso.', 1;

    IF EXISTS (SELECT 1 FROM @detalles WHERE cantidad IS NULL OR cantidad <= 0)
        THROW 51107, N'La cantidad recibida de cada producto debe ser estrictamente mayor a cero.', 1;

    IF EXISTS (SELECT 1 FROM @detalles WHERE costo_unitario IS NOT NULL AND costo_unitario < 0)
        THROW 51108, N'El costo unitario no puede ser negativo.', 1;

    IF EXISTS (
        SELECT 1 FROM @detalles d
        LEFT JOIN dbo.almacen_productos p ON p.id = d.producto_id AND p.activo = 1
        WHERE p.id IS NULL
    )
        THROW 51105, N'Uno o más productos seleccionados no existen o están dados de baja.', 1;

    IF EXISTS (
        SELECT 1 FROM @detalles d
        LEFT JOIN dbo.almacen_producto_unidades pu
          ON pu.producto_id = d.producto_id AND pu.unidad_medida_id = d.unidad_medida_id AND pu.activo = 1
        WHERE pu.id IS NULL
    )
        THROW 51106, N'Una o más unidades de medida no están configuradas para el producto seleccionado.', 1;

    DECLARE @creador_uid UNIQUEIDENTIFIER = TRY_CONVERT(UNIQUEIDENTIFIER, @usuario_id);
    IF @creador_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE id = @creador_uid)
        SET @creador_uid = NULL;

    DECLARE @receptor_uid UNIQUEIDENTIFIER = TRY_CONVERT(UNIQUEIDENTIFIER, ISNULL(NULLIF(LTRIM(RTRIM(@recibido_por)), ''), @usuario_id));
    IF @receptor_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE id = @receptor_uid AND activo = 1)
        THROW 51103, N'El usuario receptor seleccionado no existe o está inactivo.', 1;

    SET @entidad_origen = NULLIF(LTRIM(RTRIM(ISNULL(@entidad_origen, ''))), '');
    SET @entidad_documento = NULLIF(LTRIM(RTRIM(ISNULL(@entidad_documento, ''))), '');
    SET @tipo_documento = NULLIF(UPPER(LTRIM(RTRIM(ISNULL(@tipo_documento, '')))), '');
    SET @numero_documento = NULLIF(LTRIM(RTRIM(ISNULL(@numero_documento, ''))), '');
    SET @motivo_sin_documento = NULLIF(LTRIM(RTRIM(ISNULL(@motivo_sin_documento, ''))), '');
    SET @observaciones = NULLIF(LTRIM(RTRIM(ISNULL(@observaciones, ''))), '');

    IF @llego_documento = 1
        SET @motivo_sin_documento = NULL;
    ELSE IF @motivo_sin_documento IS NOT NULL AND LEN(@motivo_sin_documento) < 3
        THROW 51110, N'El motivo de ingreso sin documento debe tener al menos 3 caracteres.', 1;

    DECLARE @nuevo_num INT, @prefijo VARCHAR(10), @longitud INT, @codigo_ingreso VARCHAR(30), @ingreso_id INT;

    BEGIN TRANSACTION;
    BEGIN TRY
        SELECT
            @nuevo_num = ultimo_numero + 1,
            @prefijo = prefijo,
            @longitud = longitud_correlativo
        FROM dbo.almacen_secuencias WITH (UPDLOCK, HOLDLOCK)
        WHERE clave = 'INGRESO';

        IF @nuevo_num IS NULL
        BEGIN
            INSERT INTO dbo.almacen_secuencias (clave, prefijo, ultimo_numero, longitud_correlativo)
            VALUES ('INGRESO', 'ING', 1, 6);
            SET @nuevo_num = 1; SET @prefijo = 'ING'; SET @longitud = 6;
        END
        ELSE
        BEGIN
            UPDATE dbo.almacen_secuencias
            SET ultimo_numero = @nuevo_num, updated_at = GETDATE()
            WHERE clave = 'INGRESO';
        END

        SET @codigo_ingreso = @prefijo + '-' + RIGHT(REPLICATE('0', @longitud) + CAST(@nuevo_num AS VARCHAR(12)), @longitud);

        INSERT INTO dbo.almacen_ingresos (
            codigo, almacen_id, fecha_recepcion, recibido_por,
            tipo_ingreso_id, origen_ingreso_id, entidad_origen, entidad_documento,
            tipo_documento, numero_documento, llego_documento, motivo_sin_documento,
            observaciones, estado, creado_por
        )
        VALUES (
            @codigo_ingreso, @almacen_id, ISNULL(@fecha_recepcion, GETDATE()), @receptor_uid,
            @tipo_ingreso_id, @origen_ingreso_id, @entidad_origen, @entidad_documento,
            @tipo_documento, @numero_documento, ISNULL(@llego_documento, 1), @motivo_sin_documento,
            @observaciones, 'BORRADOR', @creador_uid
        );

        SET @ingreso_id = SCOPE_IDENTITY();

        INSERT INTO dbo.almacen_ingreso_detalles (
            ingreso_id, producto_id, unidad_medida_id, cantidad,
            factor_conversion, cantidad_base, costo_unitario, subtotal_costo,
            lote, numero_serie, fecha_vencimiento, observacion
        )
        SELECT
            @ingreso_id,
            d.producto_id,
            d.unidad_medida_id,
            d.cantidad,
            pu.factor_conversion,
            ROUND(d.cantidad * pu.factor_conversion, 4),
            d.costo_unitario,
            CASE WHEN d.costo_unitario IS NOT NULL THEN ROUND(d.cantidad * d.costo_unitario, 2) ELSE NULL END,
            d.lote,
            d.numero_serie,
            d.fecha_vencimiento,
            d.observacion
        FROM @detalles d
        INNER JOIN dbo.almacen_producto_unidades pu
          ON pu.producto_id = d.producto_id AND pu.unidad_medida_id = d.unidad_medida_id AND pu.activo = 1
        ORDER BY d.orden ASC;

        IF @adjuntos_json IS NOT NULL AND LEN(LTRIM(RTRIM(@adjuntos_json))) > 2 AND ISJSON(@adjuntos_json) = 1
        BEGIN
            INSERT INTO dbo.almacen_ingreso_adjuntos (
                ingreso_id, nombre_archivo, mime_type, tamano_bytes, contenido_base64, descripcion, subido_por
            )
            SELECT
                @ingreso_id,
                LEFT(LTRIM(RTRIM(nombreArchivo)), 255),
                LEFT(LTRIM(RTRIM(mimeType)), 100),
                tamanoBytes,
                contenidoBase64,
                NULLIF(LTRIM(RTRIM(descripcion)), ''),
                @creador_uid
            FROM OPENJSON(@adjuntos_json)
            WITH (
                nombreArchivo   NVARCHAR(255) '$.nombreArchivo',
                mimeType        VARCHAR(100)  '$.mimeType',
                tamanoBytes     INT           '$.tamanoBytes',
                contenidoBase64 NVARCHAR(MAX) '$.contenidoBase64',
                descripcion     NVARCHAR(300) '$.descripcion'
            )
            WHERE LEN(LTRIM(RTRIM(ISNULL(nombreArchivo, '')))) > 0
              AND LEN(LTRIM(RTRIM(ISNULL(contenidoBase64, '')))) > 0
              AND tamanoBytes > 0;
        END

        IF @confirmar_inmediatamente = 1
        BEGIN
            EXEC dbo.sp_almacen_confirmar_ingreso
                @ingreso_id = @ingreso_id,
                @usuario_id = @usuario_id;
        END

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH

    EXEC dbo.sp_almacen_obtener_ingreso_detalle @ingreso_id = @ingreso_id;
END
GO

-- 4.5 Editar Ingreso (SOLO permitido en estado BORRADOR)
CREATE OR ALTER PROCEDURE dbo.sp_almacen_editar_ingreso
    @ingreso_id           INT,
    @almacen_id           INT,
    @fecha_recepcion      DATETIME2 = NULL,
    @recibido_por         NVARCHAR(36) = NULL,
    @tipo_ingreso_id      INT,
    @origen_ingreso_id    INT,
    @entidad_origen       NVARCHAR(200) = NULL,
    @entidad_documento    VARCHAR(30) = NULL,
    @tipo_documento       VARCHAR(30) = NULL,
    @numero_documento     NVARCHAR(100) = NULL,
    @llego_documento      BIT = 1,
    @motivo_sin_documento NVARCHAR(500) = NULL,
    @observaciones        NVARCHAR(1000) = NULL,
    @detalles_json        NVARCHAR(MAX),
    @adjuntos_nuevos_json NVARCHAR(MAX) = NULL,
    @usuario_id           NVARCHAR(36) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @estado VARCHAR(20);
    SELECT @estado = estado FROM dbo.almacen_ingresos WHERE id = @ingreso_id;

    IF @estado IS NULL
        THROW 51111, N'El ingreso de almacén solicitado no existe.', 1;

    IF @estado <> 'BORRADOR'
        THROW 51112, N'Solo se pueden editar ingresos que se encuentren en estado BORRADOR.', 1;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_ubicaciones WHERE id = @almacen_id AND activo = 1)
        THROW 51100, N'El almacén de destino seleccionado no existe o está inactivo.', 1;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_tipos_ingreso WHERE id = @tipo_ingreso_id AND activo = 1)
        THROW 51101, N'El tipo de ingreso seleccionado no existe o está inactivo.', 1;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_origenes_ingreso WHERE id = @origen_ingreso_id AND activo = 1)
        THROW 51102, N'El origen de ingreso seleccionado no existe o está inactivo.', 1;

    IF @detalles_json IS NULL OR ISJSON(@detalles_json) <> 1
        THROW 51104, N'El detalle de productos enviado es inválido.', 1;

    DECLARE @detalles TABLE (
        orden             INT IDENTITY(1,1),
        producto_id       INT,
        unidad_medida_id  INT,
        cantidad          DECIMAL(14,4),
        costo_unitario    DECIMAL(14,4),
        lote              VARCHAR(80),
        numero_serie      VARCHAR(80),
        fecha_vencimiento DATE,
        observacion       NVARCHAR(500)
    );

    INSERT INTO @detalles (producto_id, unidad_medida_id, cantidad, costo_unitario, lote, numero_serie, fecha_vencimiento, observacion)
    SELECT
        productoId,
        unidadMedidaId,
        cantidad,
        costoUnitario,
        NULLIF(LTRIM(RTRIM(lote)), ''),
        NULLIF(LTRIM(RTRIM(numeroSerie)), ''),
        TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(fechaVencimiento)), '')),
        NULLIF(LTRIM(RTRIM(observacion)), '')
    FROM OPENJSON(@detalles_json)
    WITH (
        productoId       INT            '$.productoId',
        unidadMedidaId   INT            '$.unidadMedidaId',
        cantidad         DECIMAL(14,4)  '$.cantidad',
        costoUnitario    DECIMAL(14,4)  '$.costoUnitario',
        lote             VARCHAR(80)    '$.lote',
        numeroSerie      VARCHAR(80)    '$.numeroSerie',
        fechaVencimiento VARCHAR(20)    '$.fechaVencimiento',
        observacion      NVARCHAR(500)  '$.observacion'
    );

    IF NOT EXISTS (SELECT 1 FROM @detalles)
        THROW 51104, N'Debe mantener al menos un producto en el ingreso.', 1;

    IF EXISTS (SELECT 1 FROM @detalles WHERE cantidad IS NULL OR cantidad <= 0)
        THROW 51107, N'La cantidad recibida de cada producto debe ser estrictamente mayor a cero.', 1;

    IF EXISTS (SELECT 1 FROM @detalles WHERE costo_unitario IS NOT NULL AND costo_unitario < 0)
        THROW 51108, N'El costo unitario no puede ser negativo.', 1;

    IF EXISTS (
        SELECT 1 FROM @detalles d
        LEFT JOIN dbo.almacen_productos p ON p.id = d.producto_id AND p.activo = 1
        WHERE p.id IS NULL
    )
        THROW 51105, N'Uno o más productos seleccionados no existen o están dados de baja.', 1;

    IF EXISTS (
        SELECT 1 FROM @detalles d
        LEFT JOIN dbo.almacen_producto_unidades pu
          ON pu.producto_id = d.producto_id AND pu.unidad_medida_id = d.unidad_medida_id AND pu.activo = 1
        WHERE pu.id IS NULL
    )
        THROW 51106, N'Una o más unidades de medida no están configuradas para el producto seleccionado.', 1;

    DECLARE @editor_uid UNIQUEIDENTIFIER = TRY_CONVERT(UNIQUEIDENTIFIER, @usuario_id);
    IF @editor_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE id = @editor_uid)
        SET @editor_uid = NULL;

    DECLARE @receptor_uid UNIQUEIDENTIFIER = TRY_CONVERT(UNIQUEIDENTIFIER, NULLIF(LTRIM(RTRIM(ISNULL(@recibido_por, ''))), ''));
    IF @receptor_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE id = @receptor_uid AND activo = 1)
        THROW 51103, N'El usuario receptor seleccionado no existe o está inactivo.', 1;

    SET @entidad_origen = NULLIF(LTRIM(RTRIM(ISNULL(@entidad_origen, ''))), '');
    SET @entidad_documento = NULLIF(LTRIM(RTRIM(ISNULL(@entidad_documento, ''))), '');
    SET @tipo_documento = NULLIF(UPPER(LTRIM(RTRIM(ISNULL(@tipo_documento, '')))), '');
    SET @numero_documento = NULLIF(LTRIM(RTRIM(ISNULL(@numero_documento, ''))), '');
    SET @motivo_sin_documento = NULLIF(LTRIM(RTRIM(ISNULL(@motivo_sin_documento, ''))), '');
    SET @observaciones = NULLIF(LTRIM(RTRIM(ISNULL(@observaciones, ''))), '');

    IF @llego_documento = 1
        SET @motivo_sin_documento = NULL;
    ELSE IF @motivo_sin_documento IS NOT NULL AND LEN(@motivo_sin_documento) < 3
        THROW 51110, N'El motivo de ingreso sin documento debe tener al menos 3 caracteres.', 1;

    BEGIN TRANSACTION;
    BEGIN TRY
        UPDATE dbo.almacen_ingresos
        SET almacen_id = @almacen_id,
            fecha_recepcion = ISNULL(@fecha_recepcion, fecha_recepcion),
            recibido_por = ISNULL(@receptor_uid, recibido_por),
            tipo_ingreso_id = @tipo_ingreso_id,
            origen_ingreso_id = @origen_ingreso_id,
            entidad_origen = @entidad_origen,
            entidad_documento = @entidad_documento,
            tipo_documento = @tipo_documento,
            numero_documento = @numero_documento,
            llego_documento = ISNULL(@llego_documento, 1),
            motivo_sin_documento = @motivo_sin_documento,
            observaciones = @observaciones,
            updated_at = GETDATE()
        WHERE id = @ingreso_id;

        DELETE FROM dbo.almacen_ingreso_detalles WHERE ingreso_id = @ingreso_id;

        INSERT INTO dbo.almacen_ingreso_detalles (
            ingreso_id, producto_id, unidad_medida_id, cantidad,
            factor_conversion, cantidad_base, costo_unitario, subtotal_costo,
            lote, numero_serie, fecha_vencimiento, observacion
        )
        SELECT
            @ingreso_id,
            d.producto_id,
            d.unidad_medida_id,
            d.cantidad,
            pu.factor_conversion,
            ROUND(d.cantidad * pu.factor_conversion, 4),
            d.costo_unitario,
            CASE WHEN d.costo_unitario IS NOT NULL THEN ROUND(d.cantidad * d.costo_unitario, 2) ELSE NULL END,
            d.lote,
            d.numero_serie,
            d.fecha_vencimiento,
            d.observacion
        FROM @detalles d
        INNER JOIN dbo.almacen_producto_unidades pu
          ON pu.producto_id = d.producto_id AND pu.unidad_medida_id = d.unidad_medida_id AND pu.activo = 1
        ORDER BY d.orden ASC;

        IF @adjuntos_nuevos_json IS NOT NULL AND LEN(LTRIM(RTRIM(@adjuntos_nuevos_json))) > 2 AND ISJSON(@adjuntos_nuevos_json) = 1
        BEGIN
            INSERT INTO dbo.almacen_ingreso_adjuntos (
                ingreso_id, nombre_archivo, mime_type, tamano_bytes, contenido_base64, descripcion, subido_por
            )
            SELECT
                @ingreso_id,
                LEFT(LTRIM(RTRIM(nombreArchivo)), 255),
                LEFT(LTRIM(RTRIM(mimeType)), 100),
                tamanoBytes,
                contenidoBase64,
                NULLIF(LTRIM(RTRIM(descripcion)), ''),
                @editor_uid
            FROM OPENJSON(@adjuntos_nuevos_json)
            WITH (
                nombreArchivo   NVARCHAR(255) '$.nombreArchivo',
                mimeType        VARCHAR(100)  '$.mimeType',
                tamanoBytes     INT           '$.tamanoBytes',
                contenidoBase64 NVARCHAR(MAX) '$.contenidoBase64',
                descripcion     NVARCHAR(300) '$.descripcion'
            )
            WHERE LEN(LTRIM(RTRIM(ISNULL(nombreArchivo, '')))) > 0
              AND LEN(LTRIM(RTRIM(ISNULL(contenidoBase64, '')))) > 0
              AND tamanoBytes > 0;
        END

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH

    EXEC dbo.sp_almacen_obtener_ingreso_detalle @ingreso_id = @ingreso_id;
END
GO

-- 4.6 Anular Ingreso (si CONFIRMADO, revierte stock atómicamente con REVERSION_INGRESO sin stock negativo)
CREATE OR ALTER PROCEDURE dbo.sp_almacen_anular_ingreso
    @ingreso_id       INT,
    @motivo_anulacion NVARCHAR(500),
    @usuario_id       NVARCHAR(36) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    SET @motivo_anulacion = LTRIM(RTRIM(ISNULL(@motivo_anulacion, '')));
    IF LEN(@motivo_anulacion) < 5
        THROW 51113, N'Debe especificar un motivo de anulación de al menos 5 caracteres.', 1;

    DECLARE @usuario_uid UNIQUEIDENTIFIER = TRY_CONVERT(UNIQUEIDENTIFIER, @usuario_id);
    IF @usuario_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE id = @usuario_uid)
        SET @usuario_uid = NULL;

    BEGIN TRANSACTION;
    BEGIN TRY
        DECLARE @almacen_id INT, @estado VARCHAR(20), @codigo_ingreso VARCHAR(30);

        SELECT
            @almacen_id = almacen_id,
            @estado = estado,
            @codigo_ingreso = codigo
        FROM dbo.almacen_ingresos WITH (UPDLOCK, HOLDLOCK)
        WHERE id = @ingreso_id;

        IF @estado IS NULL
            THROW 51111, N'El ingreso de almacén solicitado no existe.', 1;

        IF @estado = 'ANULADO'
            THROW 51112, N'El ingreso ya se encuentra en estado ANULADO.', 1;

        IF @estado = 'CONFIRMADO'
        BEGIN
            DECLARE @det_id INT, @prod_id INT, @um_id INT, @cant DECIMAL(14,4),
                    @factor DECIMAL(14,4), @cant_base DECIMAL(14,4),
                    @stock_ant DECIMAL(14,4), @stock_post DECIMAL(14,4), @mov_rev_id INT,
                    @prod_nombre NVARCHAR(200), @abrev_base VARCHAR(20);

            DECLARE cur_rev CURSOR LOCAL FAST_FORWARD FOR
                SELECT d.id, d.producto_id, d.unidad_medida_id, d.cantidad, d.factor_conversion, d.cantidad_base,
                       p.nombre, ub.abreviatura
                FROM dbo.almacen_ingreso_detalles d
                INNER JOIN dbo.almacen_productos p ON p.id = d.producto_id
                INNER JOIN dbo.sunat_unidades_medida ub ON ub.id = p.unidad_base_id
                WHERE d.ingreso_id = @ingreso_id
                ORDER BY d.id ASC;

            OPEN cur_rev;
            FETCH NEXT FROM cur_rev INTO @det_id, @prod_id, @um_id, @cant, @factor, @cant_base, @prod_nombre, @abrev_base;

            WHILE @@FETCH_STATUS = 0
            BEGIN
                SET @stock_ant = 0;
                SELECT @stock_ant = stock_actual
                FROM dbo.almacen_stock WITH (UPDLOCK, HOLDLOCK)
                WHERE almacen_id = @almacen_id AND producto_id = @prod_id;

                IF @stock_ant IS NULL SET @stock_ant = 0;

                IF @stock_ant < @cant_base
                BEGIN
                    CLOSE cur_rev; DEALLOCATE cur_rev;
                    DECLARE @msg_rev NVARCHAR(400) = N'Stock insuficiente para revertir el producto "' + @prod_nombre
                        + N'". Stock disponible: ' + FORMAT(@stock_ant, '0.####') + N' ' + @abrev_base
                        + N', requerido para anular ingreso: ' + FORMAT(@cant_base, '0.####') + N' ' + @abrev_base + N'.';
                    THROW 51114, @msg_rev, 1;
                END

                SET @stock_post = @stock_ant - @cant_base;

                UPDATE dbo.almacen_stock
                SET stock_actual = @stock_post, updated_at = GETDATE()
                WHERE almacen_id = @almacen_id AND producto_id = @prod_id;

                INSERT INTO dbo.almacen_movimientos (
                    almacen_id, producto_id, tipo_movimiento, referencia_tipo, referencia_id,
                    unidad_medida_id, cantidad_movimiento, factor_conversion, cantidad_base,
                    variacion_stock, stock_anterior, stock_posterior, observacion, usuario_id
                )
                VALUES (
                    @almacen_id, @prod_id, 'REVERSION_INGRESO', 'INGRESO_ALMACEN', @ingreso_id,
                    @um_id, @cant, @factor, @cant_base,
                    -@cant_base, @stock_ant, @stock_post,
                    LEFT(N'Reversión por anulación de ingreso ' + @codigo_ingreso + N': ' + @motivo_anulacion, 1000),
                    @usuario_uid
                );

                SET @mov_rev_id = SCOPE_IDENTITY();

                UPDATE dbo.almacen_ingreso_detalles
                SET movimiento_reversion_id = @mov_rev_id, updated_at = GETDATE()
                WHERE id = @det_id;

                FETCH NEXT FROM cur_rev INTO @det_id, @prod_id, @um_id, @cant, @factor, @cant_base, @prod_nombre, @abrev_base;
            END

            CLOSE cur_rev;
            DEALLOCATE cur_rev;
        END

        UPDATE dbo.almacen_ingresos
        SET estado = 'ANULADO',
            motivo_anulacion = @motivo_anulacion,
            anulado_por = @usuario_uid,
            anulado_at = GETDATE(),
            updated_at = GETDATE()
        WHERE id = @ingreso_id;

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF CURSOR_STATUS('local', 'cur_rev') >= 0
        BEGIN
            CLOSE cur_rev;
            DEALLOCATE cur_rev;
        END
        IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH

    EXEC dbo.sp_almacen_obtener_ingreso_detalle @ingreso_id = @ingreso_id;
END
GO

-- 4.7 Listar Ingresos (Cabeceras con paginación y filtros completos)
CREATE OR ALTER PROCEDURE dbo.sp_almacen_listar_ingresos
    @search            NVARCHAR(200) = NULL,
    @almacen_id        INT = NULL,
    @producto_id       INT = NULL,
    @tipo_ingreso_id   INT = NULL,
    @origen_ingreso_id INT = NULL,
    @proveedor         NVARCHAR(200) = NULL,
    @numero_documento  NVARCHAR(100) = NULL,
    @llego_documento   VARCHAR(10) = 'TODOS',
    @recibido_por      NVARCHAR(36) = NULL,
    @estado            VARCHAR(20) = 'TODOS',
    @fecha_desde       DATE = NULL,
    @fecha_hasta       DATE = NULL,
    @page              INT = 1,
    @limit             INT = 10
AS
BEGIN
    SET NOCOUNT ON;

    IF @page IS NULL OR @page < 1 SET @page = 1;
    IF @limit IS NULL OR @limit < 1 SET @limit = 10;
    IF @limit > 200 SET @limit = 200;

    DECLARE @offset INT = (@page - 1) * @limit;
    DECLARE @rec_uid UNIQUEIDENTIFIER = TRY_CONVERT(UNIQUEIDENTIFIER, @recibido_por);

    ;WITH Base AS (
        SELECT
            i.id,
            i.codigo,
            i.almacen_id,
            al.codigo AS almacen_codigo,
            al.nombre AS almacen_nombre,
            i.fecha_recepcion,
            CAST(i.recibido_por AS NVARCHAR(36)) AS recibido_por,
            urec.nombre_completo AS recibido_por_nombre,
            i.tipo_ingreso_id,
            ti.codigo AS tipo_ingreso_codigo,
            ti.nombre AS tipo_ingreso_nombre,
            i.origen_ingreso_id,
            oi.codigo AS origen_ingreso_codigo,
            oi.nombre AS origen_ingreso_nombre,
            i.entidad_origen,
            i.entidad_documento,
            i.tipo_documento,
            i.numero_documento,
            i.llego_documento,
            i.motivo_sin_documento,
            i.observaciones,
            i.estado,
            CAST(i.creado_por AS NVARCHAR(36)) AS creado_por,
            ucre.nombre_completo AS creado_por_nombre,
            i.confirmado_at,
            i.anulado_at,
            i.created_at,
            ISNULL(agg.total_lineas, 0) AS total_lineas,
            ISNULL(agg.total_cantidad_base, 0) AS total_cantidad_base,
            ISNULL(agg.monto_total, 0) AS monto_total,
            ISNULL(adj.total_adjuntos, 0) AS total_adjuntos,
            COUNT(*) OVER() AS total_registros
        FROM dbo.almacen_ingresos i
        INNER JOIN dbo.almacen_ubicaciones al ON al.id = i.almacen_id
        INNER JOIN dbo.almacen_tipos_ingreso ti ON ti.id = i.tipo_ingreso_id
        INNER JOIN dbo.almacen_origenes_ingreso oi ON oi.id = i.origen_ingreso_id
        LEFT JOIN dbo.usuarios urec ON urec.id = i.recibido_por
        LEFT JOIN dbo.usuarios ucre ON ucre.id = i.creado_por
        OUTER APPLY (
            SELECT
                COUNT(*) AS total_lineas,
                SUM(d.cantidad_base) AS total_cantidad_base,
                SUM(ISNULL(d.subtotal_costo, 0)) AS monto_total
            FROM dbo.almacen_ingreso_detalles d
            WHERE d.ingreso_id = i.id
        ) agg
        OUTER APPLY (
            SELECT COUNT(*) AS total_adjuntos
            FROM dbo.almacen_ingreso_adjuntos a
            WHERE a.ingreso_id = i.id
        ) adj
        WHERE (@almacen_id IS NULL OR i.almacen_id = @almacen_id)
          AND (@tipo_ingreso_id IS NULL OR i.tipo_ingreso_id = @tipo_ingreso_id)
          AND (@origen_ingreso_id IS NULL OR i.origen_ingreso_id = @origen_ingreso_id)
          AND (@rec_uid IS NULL OR i.recibido_por = @rec_uid)
          AND (@estado IS NULL OR @estado = 'TODOS' OR i.estado = @estado)
          AND (@fecha_desde IS NULL OR CAST(i.fecha_recepcion AS DATE) >= @fecha_desde)
          AND (@fecha_hasta IS NULL OR CAST(i.fecha_recepcion AS DATE) <= @fecha_hasta)
          AND (
              @llego_documento IS NULL OR @llego_documento = 'TODOS'
              OR (@llego_documento = 'SI' AND i.llego_documento = 1)
              OR (@llego_documento = 'NO' AND i.llego_documento = 0)
          )
          AND (
              @proveedor IS NULL OR LTRIM(RTRIM(@proveedor)) = ''
              OR i.entidad_origen LIKE N'%' + LTRIM(RTRIM(@proveedor)) + N'%'
              OR i.entidad_documento LIKE N'%' + LTRIM(RTRIM(@proveedor)) + N'%'
          )
          AND (
              @numero_documento IS NULL OR LTRIM(RTRIM(@numero_documento)) = ''
              OR i.numero_documento LIKE N'%' + LTRIM(RTRIM(@numero_documento)) + N'%'
          )
          AND (
              @producto_id IS NULL
              OR EXISTS (
                  SELECT 1 FROM dbo.almacen_ingreso_detalles dp
                  WHERE dp.ingreso_id = i.id AND dp.producto_id = @producto_id
              )
          )
          AND (
              @search IS NULL OR LTRIM(RTRIM(@search)) = ''
              OR i.codigo LIKE N'%' + LTRIM(RTRIM(@search)) + N'%'
              OR i.numero_documento LIKE N'%' + LTRIM(RTRIM(@search)) + N'%'
              OR i.entidad_origen LIKE N'%' + LTRIM(RTRIM(@search)) + N'%'
              OR i.observaciones LIKE N'%' + LTRIM(RTRIM(@search)) + N'%'
              OR EXISTS (
                  SELECT 1
                  FROM dbo.almacen_ingreso_detalles ds
                  INNER JOIN dbo.almacen_productos ps ON ps.id = ds.producto_id
                  WHERE ds.ingreso_id = i.id
                    AND (ps.nombre LIKE N'%' + LTRIM(RTRIM(@search)) + N'%' OR ps.codigo LIKE N'%' + LTRIM(RTRIM(@search)) + N'%')
              )
          )
    )
    SELECT *
    FROM Base
    ORDER BY fecha_recepcion DESC, id DESC
    OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;
END
GO

-- 4.8 Reporte Detallado de Ingresos (a nivel de línea + totales por producto + totales por fecha)
CREATE OR ALTER PROCEDURE dbo.sp_almacen_reporte_ingresos
    @search            NVARCHAR(200) = NULL,
    @almacen_id        INT = NULL,
    @producto_id       INT = NULL,
    @tipo_ingreso_id   INT = NULL,
    @origen_ingreso_id INT = NULL,
    @proveedor         NVARCHAR(200) = NULL,
    @numero_documento  NVARCHAR(100) = NULL,
    @llego_documento   VARCHAR(10) = 'TODOS',
    @recibido_por      NVARCHAR(36) = NULL,
    @estado            VARCHAR(20) = 'TODOS',
    @fecha_desde       DATE = NULL,
    @fecha_hasta       DATE = NULL,
    @page              INT = 1,
    @limit             INT = 25
AS
BEGIN
    SET NOCOUNT ON;

    IF @page IS NULL OR @page < 1 SET @page = 1;
    IF @limit IS NULL OR @limit < 1 SET @limit = 25;
    IF @limit > 2000 SET @limit = 2000;

    DECLARE @offset INT = (@page - 1) * @limit;
    DECLARE @rec_uid UNIQUEIDENTIFIER = TRY_CONVERT(UNIQUEIDENTIFIER, @recibido_por);

    CREATE TABLE #Filtrado (
        detalle_id              INT,
        ingreso_id              INT,
        ingreso_codigo          VARCHAR(30),
        fecha_recepcion         DATETIME2,
        almacen_id              INT,
        almacen_codigo          VARCHAR(20),
        almacen_nombre          NVARCHAR(150),
        producto_id             INT,
        producto_codigo         VARCHAR(30),
        producto_nombre         NVARCHAR(200),
        unidad_medida_id        INT,
        unidad_codigo           VARCHAR(10),
        unidad_abreviatura      VARCHAR(20),
        unidad_base_abreviatura VARCHAR(20),
        cantidad                DECIMAL(14,4),
        factor_conversion       DECIMAL(14,4),
        cantidad_base           DECIMAL(14,4),
        costo_unitario          DECIMAL(14,4),
        subtotal_costo          DECIMAL(14,2),
        lote                    VARCHAR(80),
        numero_serie            VARCHAR(80),
        fecha_vencimiento       DATE,
        origen_codigo           VARCHAR(30),
        origen_nombre           NVARCHAR(120),
        entidad_origen          NVARCHAR(200),
        entidad_documento       VARCHAR(30),
        tipo_ingreso_codigo     VARCHAR(30),
        tipo_ingreso_nombre     NVARCHAR(120),
        tipo_documento          VARCHAR(30),
        numero_documento        NVARCHAR(100),
        llego_documento         BIT,
        motivo_sin_documento    NVARCHAR(500),
        recibido_por            NVARCHAR(36),
        recibido_por_nombre     NVARCHAR(200),
        estado                  VARCHAR(20),
        observacion_linea       NVARCHAR(500),
        observaciones_cabecera  NVARCHAR(1000),
        total_adjuntos          INT
    );

    INSERT INTO #Filtrado
    SELECT
        d.id,
        i.id,
        i.codigo,
        i.fecha_recepcion,
        i.almacen_id,
        al.codigo,
        al.nombre,
        d.producto_id,
        p.codigo,
        p.nombre,
        d.unidad_medida_id,
        um.codigo_sunat,
        um.abreviatura,
        ub.abreviatura,
        d.cantidad,
        d.factor_conversion,
        d.cantidad_base,
        d.costo_unitario,
        d.subtotal_costo,
        d.lote,
        d.numero_serie,
        d.fecha_vencimiento,
        oi.codigo,
        oi.nombre,
        i.entidad_origen,
        i.entidad_documento,
        ti.codigo,
        ti.nombre,
        i.tipo_documento,
        i.numero_documento,
        i.llego_documento,
        i.motivo_sin_documento,
        CAST(i.recibido_por AS NVARCHAR(36)),
        urec.nombre_completo,
        i.estado,
        d.observacion,
        i.observaciones,
        ISNULL(adj.total_adjuntos, 0)
    FROM dbo.almacen_ingreso_detalles d
    INNER JOIN dbo.almacen_ingresos i ON i.id = d.ingreso_id
    INNER JOIN dbo.almacen_ubicaciones al ON al.id = i.almacen_id
    INNER JOIN dbo.almacen_productos p ON p.id = d.producto_id
    INNER JOIN dbo.sunat_unidades_medida um ON um.id = d.unidad_medida_id
    INNER JOIN dbo.sunat_unidades_medida ub ON ub.id = p.unidad_base_id
    INNER JOIN dbo.almacen_tipos_ingreso ti ON ti.id = i.tipo_ingreso_id
    INNER JOIN dbo.almacen_origenes_ingreso oi ON oi.id = i.origen_ingreso_id
    LEFT JOIN dbo.usuarios urec ON urec.id = i.recibido_por
    OUTER APPLY (
        SELECT COUNT(*) AS total_adjuntos
        FROM dbo.almacen_ingreso_adjuntos a
        WHERE a.ingreso_id = i.id
    ) adj
    WHERE (@almacen_id IS NULL OR i.almacen_id = @almacen_id)
      AND (@producto_id IS NULL OR d.producto_id = @producto_id)
      AND (@tipo_ingreso_id IS NULL OR i.tipo_ingreso_id = @tipo_ingreso_id)
      AND (@origen_ingreso_id IS NULL OR i.origen_ingreso_id = @origen_ingreso_id)
      AND (@rec_uid IS NULL OR i.recibido_por = @rec_uid)
      AND (@estado IS NULL OR @estado = 'TODOS' OR i.estado = @estado)
      AND (@fecha_desde IS NULL OR CAST(i.fecha_recepcion AS DATE) >= @fecha_desde)
      AND (@fecha_hasta IS NULL OR CAST(i.fecha_recepcion AS DATE) <= @fecha_hasta)
      AND (
          @llego_documento IS NULL OR @llego_documento = 'TODOS'
          OR (@llego_documento = 'SI' AND i.llego_documento = 1)
          OR (@llego_documento = 'NO' AND i.llego_documento = 0)
      )
      AND (
          @proveedor IS NULL OR LTRIM(RTRIM(@proveedor)) = ''
          OR i.entidad_origen LIKE N'%' + LTRIM(RTRIM(@proveedor)) + N'%'
          OR i.entidad_documento LIKE N'%' + LTRIM(RTRIM(@proveedor)) + N'%'
      )
      AND (
          @numero_documento IS NULL OR LTRIM(RTRIM(@numero_documento)) = ''
          OR i.numero_documento LIKE N'%' + LTRIM(RTRIM(@numero_documento)) + N'%'
      )
      AND (
          @search IS NULL OR LTRIM(RTRIM(@search)) = ''
          OR i.codigo LIKE N'%' + LTRIM(RTRIM(@search)) + N'%'
          OR p.codigo LIKE N'%' + LTRIM(RTRIM(@search)) + N'%'
          OR p.nombre LIKE N'%' + LTRIM(RTRIM(@search)) + N'%'
          OR i.entidad_origen LIKE N'%' + LTRIM(RTRIM(@search)) + N'%'
          OR i.numero_documento LIKE N'%' + LTRIM(RTRIM(@search)) + N'%'
          OR i.observaciones LIKE N'%' + LTRIM(RTRIM(@search)) + N'%'
          OR d.observacion LIKE N'%' + LTRIM(RTRIM(@search)) + N'%'
      );

    DECLARE @total_registros INT = (SELECT COUNT(*) FROM #Filtrado);

    SELECT
        @total_registros AS total_registros,
        ISNULL((
            SELECT
                detalle_id AS detalleId,
                ingreso_id AS ingresoId,
                ingreso_codigo AS ingresoCodigo,
                fecha_recepcion AS fechaRecepcion,
                almacen_id AS almacenId,
                almacen_codigo AS almacenCodigo,
                almacen_nombre AS almacenNombre,
                producto_id AS productoId,
                producto_codigo AS productoCodigo,
                producto_nombre AS productoNombre,
                unidad_medida_id AS unidadMedidaId,
                unidad_codigo AS unidadCodigo,
                unidad_abreviatura AS unidadAbreviatura,
                unidad_base_abreviatura AS unidadBaseAbreviatura,
                cantidad,
                factor_conversion AS factorConversion,
                cantidad_base AS cantidadBase,
                costo_unitario AS costoUnitario,
                subtotal_costo AS subtotalCosto,
                lote,
                numero_serie AS numeroSerie,
                CONVERT(VARCHAR(10), fecha_vencimiento, 23) AS fechaVencimiento,
                origen_codigo AS origenCodigo,
                origen_nombre AS origenNombre,
                entidad_origen AS entidadOrigen,
                entidad_documento AS entidadDocumento,
                tipo_ingreso_codigo AS tipoIngresoCodigo,
                tipo_ingreso_nombre AS tipoIngresoNombre,
                tipo_documento AS tipoDocumento,
                numero_documento AS numeroDocumento,
                llego_documento AS llegoDocumento,
                motivo_sin_documento AS motivoSinDocumento,
                recibido_por AS recibidoPor,
                recibido_por_nombre AS recibidoPorNombre,
                estado,
                observacion_linea AS observacionLinea,
                observaciones_cabecera AS observacionesCabecera,
                total_adjuntos AS totalAdjuntos
            FROM #Filtrado
            ORDER BY fecha_recepcion DESC, ingreso_id DESC, detalle_id ASC
            OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
            FOR JSON PATH
        ), '[]') AS items_json,
        ISNULL((
            SELECT
                producto_id AS productoId,
                producto_codigo AS productoCodigo,
                producto_nombre AS productoNombre,
                unidad_base_abreviatura AS unidadBaseAbreviatura,
                COUNT(DISTINCT ingreso_id) AS totalIngresos,
                COUNT(*) AS totalLineas,
                SUM(cantidad_base) AS totalCantidadBase,
                SUM(ISNULL(subtotal_costo, 0)) AS totalCosto
            FROM #Filtrado
            GROUP BY producto_id, producto_codigo, producto_nombre, unidad_base_abreviatura
            ORDER BY SUM(cantidad_base) DESC, producto_nombre ASC
            FOR JSON PATH
        ), '[]') AS totales_por_producto_json,
        ISNULL((
            SELECT
                CONVERT(VARCHAR(10), CAST(fecha_recepcion AS DATE), 23) AS fecha,
                COUNT(DISTINCT ingreso_id) AS totalIngresos,
                COUNT(*) AS totalLineas,
                SUM(cantidad_base) AS totalCantidadBase,
                SUM(ISNULL(subtotal_costo, 0)) AS totalCosto
            FROM #Filtrado
            GROUP BY CAST(fecha_recepcion AS DATE)
            ORDER BY CAST(fecha_recepcion AS DATE) DESC
            FOR JSON PATH
        ), '[]') AS totales_por_fecha_json,
        ISNULL((
            SELECT
                COUNT(DISTINCT ingreso_id) AS totalIngresos,
                COUNT(*) AS totalLineas,
                ISNULL(SUM(cantidad_base), 0) AS totalCantidadBase,
                ISNULL(SUM(ISNULL(subtotal_costo, 0)), 0) AS totalCosto,
                COUNT(DISTINCT CASE WHEN llego_documento = 1 THEN ingreso_id END) AS ingresosConDocumento,
                COUNT(DISTINCT CASE WHEN llego_documento = 0 THEN ingreso_id END) AS ingresosSinDocumento
            FROM #Filtrado
            FOR JSON PATH, WITHOUT_ARRAY_WRAPPER
        ), '{}') AS resumen_json;

    DROP TABLE #Filtrado;
END
GO
