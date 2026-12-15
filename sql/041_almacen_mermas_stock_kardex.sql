-- ==============================================================================
-- MIGRACIÓN 041: Módulo Almacén — Submódulo Mermas, Stock por Almacén y Kardex
-- Base de datos: DBCIPBeneficios (SQL Server)
-- Estándares:
--   - PK numérica INT IDENTITY(1,1) en todas las tablas nuevas
--   - Normalización estricta 3FN: almacen_ubicaciones, almacen_motivos_merma,
--     almacen_stock, almacen_movimientos (Kardex) y almacen_mermas
--   - Stock nunca negativo (CHECK stock_actual >= 0 + bloqueo UPDLOCK, HOLDLOCK)
--   - Confirmación y anulación atómicas (XACT_ABORT ON) con movimiento inverso
--   - Observación obligatoria (CHECK LEN >= 5) y trazabilidad completa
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

-- 1.1 Catálogo de Almacenes / Ubicaciones
IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.almacen_ubicaciones') AND type = 'U')
BEGIN
    CREATE TABLE dbo.almacen_ubicaciones (
        id          INT IDENTITY(1,1) NOT NULL,
        codigo      VARCHAR(20)       NOT NULL,
        nombre      NVARCHAR(150)     NOT NULL,
        direccion   NVARCHAR(300)     NULL,
        responsable NVARCHAR(150)     NULL,
        activo      BIT               NOT NULL CONSTRAINT DF_almacen_ub_activo DEFAULT (1),
        created_at  DATETIME2         NOT NULL CONSTRAINT DF_almacen_ub_created DEFAULT (GETDATE()),
        updated_at  DATETIME2         NOT NULL CONSTRAINT DF_almacen_ub_updated DEFAULT (GETDATE()),

        CONSTRAINT PK_almacen_ubicaciones PRIMARY KEY CLUSTERED (id),
        CONSTRAINT UQ_almacen_ubicaciones_codigo UNIQUE (codigo),
        CONSTRAINT UQ_almacen_ubicaciones_nombre UNIQUE (nombre)
    );
    CREATE INDEX IX_almacen_ubicaciones_activo ON dbo.almacen_ubicaciones (activo, nombre);
END
GO

-- 1.2 Catálogo de Motivos de Merma (3FN)
IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.almacen_motivos_merma') AND type = 'U')
BEGIN
    CREATE TABLE dbo.almacen_motivos_merma (
        id          INT IDENTITY(1,1) NOT NULL,
        codigo      VARCHAR(30)       NOT NULL,
        nombre      NVARCHAR(120)     NOT NULL,
        descripcion NVARCHAR(400)     NULL,
        activo      BIT               NOT NULL CONSTRAINT DF_almacen_mm_activo DEFAULT (1),
        created_at  DATETIME2         NOT NULL CONSTRAINT DF_almacen_mm_created DEFAULT (GETDATE()),
        updated_at  DATETIME2         NOT NULL CONSTRAINT DF_almacen_mm_updated DEFAULT (GETDATE()),

        CONSTRAINT PK_almacen_motivos_merma PRIMARY KEY CLUSTERED (id),
        CONSTRAINT UQ_almacen_motivos_merma_codigo UNIQUE (codigo),
        CONSTRAINT UQ_almacen_motivos_merma_nombre UNIQUE (nombre)
    );
END
GO

-- 1.3 Stock Actual por Almacén y Producto (expresado siempre en UNIDAD BASE del producto)
IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.almacen_stock') AND type = 'U')
BEGIN
    CREATE TABLE dbo.almacen_stock (
        id           INT IDENTITY(1,1) NOT NULL,
        almacen_id   INT               NOT NULL,
        producto_id  INT               NOT NULL,
        stock_actual DECIMAL(14,4)     NOT NULL CONSTRAINT DF_almacen_stock_actual DEFAULT (0),
        created_at   DATETIME2         NOT NULL CONSTRAINT DF_almacen_stock_created DEFAULT (GETDATE()),
        updated_at   DATETIME2         NOT NULL CONSTRAINT DF_almacen_stock_updated DEFAULT (GETDATE()),

        CONSTRAINT PK_almacen_stock PRIMARY KEY CLUSTERED (id),
        CONSTRAINT UQ_almacen_stock_almacen_producto UNIQUE (almacen_id, producto_id),
        CONSTRAINT CK_almacen_stock_no_negativo CHECK (stock_actual >= 0),
        CONSTRAINT FK_almacen_stock_almacen_ubicaciones
            FOREIGN KEY (almacen_id) REFERENCES dbo.almacen_ubicaciones(id),
        CONSTRAINT FK_almacen_stock_almacen_productos
            FOREIGN KEY (producto_id) REFERENCES dbo.almacen_productos(id)
    );
    CREATE INDEX IX_almacen_stock_producto ON dbo.almacen_stock (producto_id, almacen_id);
END
GO

-- 1.4 Movimientos de Inventario (Kardex Inmutable)
IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.almacen_movimientos') AND type = 'U')
BEGIN
    CREATE TABLE dbo.almacen_movimientos (
        id                  INT IDENTITY(1,1) NOT NULL,
        almacen_id          INT               NOT NULL,
        producto_id         INT               NOT NULL,
        tipo_movimiento     VARCHAR(30)       NOT NULL, -- INGRESO | SALIDA | MERMA | REVERSION_MERMA | AJUSTE
        referencia_tipo     VARCHAR(30)       NULL,     -- MERMA | INGRESO_STOCK | AJUSTE
        referencia_id       INT               NULL,
        unidad_medida_id    INT               NOT NULL,
        cantidad_movimiento DECIMAL(14,4)     NOT NULL,
        factor_conversion   DECIMAL(14,4)     NOT NULL,
        cantidad_base       DECIMAL(14,4)     NOT NULL,
        variacion_stock     DECIMAL(14,4)     NOT NULL, -- + ingreso/reversión, - merma/salida
        stock_anterior      DECIMAL(14,4)     NOT NULL,
        stock_posterior     DECIMAL(14,4)     NOT NULL,
        observacion         NVARCHAR(1000)    NULL,
        usuario_id          UNIQUEIDENTIFIER  NULL,
        created_at          DATETIME2         NOT NULL CONSTRAINT DF_almacen_mov_created DEFAULT (GETDATE()),

        CONSTRAINT PK_almacen_movimientos PRIMARY KEY CLUSTERED (id),
        CONSTRAINT CK_almacen_mov_tipo CHECK (tipo_movimiento IN ('INGRESO', 'SALIDA', 'MERMA', 'REVERSION_MERMA', 'AJUSTE')),
        CONSTRAINT CK_almacen_mov_cantidades CHECK (cantidad_movimiento > 0 AND factor_conversion > 0 AND cantidad_base > 0),
        CONSTRAINT CK_almacen_mov_stocks CHECK (stock_anterior >= 0 AND stock_posterior >= 0),
        CONSTRAINT FK_almacen_movimientos_almacen_ubicaciones
            FOREIGN KEY (almacen_id) REFERENCES dbo.almacen_ubicaciones(id),
        CONSTRAINT FK_almacen_movimientos_almacen_productos
            FOREIGN KEY (producto_id) REFERENCES dbo.almacen_productos(id),
        CONSTRAINT FK_almacen_movimientos_sunat_unidades_medida
            FOREIGN KEY (unidad_medida_id) REFERENCES dbo.sunat_unidades_medida(id),
        CONSTRAINT FK_almacen_movimientos_usuarios
            FOREIGN KEY (usuario_id) REFERENCES dbo.usuarios(id)
    );
    CREATE INDEX IX_almacen_movimientos_prod_fecha ON dbo.almacen_movimientos (producto_id, almacen_id, created_at DESC);
    CREATE INDEX IX_almacen_movimientos_ref ON dbo.almacen_movimientos (referencia_tipo, referencia_id);
END
GO

-- 1.5 Registro de Mermas por Deterioro / Pérdida
IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.almacen_mermas') AND type = 'U')
BEGIN
    CREATE TABLE dbo.almacen_mermas (
        id                      INT IDENTITY(1,1) NOT NULL,
        codigo                  VARCHAR(30)       NOT NULL,
        almacen_id              INT               NOT NULL,
        producto_id             INT               NOT NULL,
        unidad_medida_id        INT               NOT NULL,
        motivo_merma_id         INT               NOT NULL,
        cantidad                DECIMAL(14,4)     NOT NULL,
        factor_conversion       DECIMAL(14,4)     NOT NULL,
        cantidad_base           DECIMAL(14,4)     NOT NULL,
        observacion             NVARCHAR(1000)    NOT NULL,
        estado                  VARCHAR(20)       NOT NULL CONSTRAINT DF_almacen_merma_estado DEFAULT ('BORRADOR'),
        fecha_merma             DATETIME2         NOT NULL CONSTRAINT DF_almacen_merma_fecha DEFAULT (GETDATE()),
        movimiento_descuento_id INT               NULL,
        movimiento_reversion_id INT               NULL,
        motivo_anulacion        NVARCHAR(500)     NULL,
        registrado_por          UNIQUEIDENTIFIER  NULL,
        confirmado_por          UNIQUEIDENTIFIER  NULL,
        confirmado_at           DATETIME2         NULL,
        anulado_por             UNIQUEIDENTIFIER  NULL,
        anulado_at              DATETIME2         NULL,
        created_at              DATETIME2         NOT NULL CONSTRAINT DF_almacen_merma_created DEFAULT (GETDATE()),
        updated_at              DATETIME2         NOT NULL CONSTRAINT DF_almacen_merma_updated DEFAULT (GETDATE()),

        CONSTRAINT PK_almacen_mermas PRIMARY KEY CLUSTERED (id),
        CONSTRAINT UQ_almacen_mermas_codigo UNIQUE (codigo),
        CONSTRAINT CK_almacen_mermas_cant CHECK (cantidad > 0 AND factor_conversion > 0 AND cantidad_base > 0),
        CONSTRAINT CK_almacen_mermas_obs CHECK (LEN(LTRIM(RTRIM(observacion))) >= 5),
        CONSTRAINT CK_almacen_mermas_estado CHECK (estado IN ('BORRADOR', 'CONFIRMADA', 'ANULADA')),
        CONSTRAINT FK_almacen_mermas_almacen_ubicaciones
            FOREIGN KEY (almacen_id) REFERENCES dbo.almacen_ubicaciones(id),
        CONSTRAINT FK_almacen_mermas_almacen_productos
            FOREIGN KEY (producto_id) REFERENCES dbo.almacen_productos(id),
        CONSTRAINT FK_almacen_mermas_sunat_unidades_medida
            FOREIGN KEY (unidad_medida_id) REFERENCES dbo.sunat_unidades_medida(id),
        CONSTRAINT FK_almacen_mermas_almacen_motivos_merma
            FOREIGN KEY (motivo_merma_id) REFERENCES dbo.almacen_motivos_merma(id),
        CONSTRAINT FK_almacen_mermas_mov_descuento
            FOREIGN KEY (movimiento_descuento_id) REFERENCES dbo.almacen_movimientos(id),
        CONSTRAINT FK_almacen_mermas_mov_reversion
            FOREIGN KEY (movimiento_reversion_id) REFERENCES dbo.almacen_movimientos(id),
        CONSTRAINT FK_almacen_mermas_usuario_registro
            FOREIGN KEY (registrado_por) REFERENCES dbo.usuarios(id),
        CONSTRAINT FK_almacen_mermas_usuario_confirma
            FOREIGN KEY (confirmado_por) REFERENCES dbo.usuarios(id),
        CONSTRAINT FK_almacen_mermas_usuario_anula
            FOREIGN KEY (anulado_por) REFERENCES dbo.usuarios(id)
    );

    CREATE INDEX IX_almacen_mermas_filtros ON dbo.almacen_mermas (estado, fecha_merma DESC, almacen_id, producto_id);
    CREATE INDEX IX_almacen_mermas_motivo ON dbo.almacen_mermas (motivo_merma_id);
    CREATE INDEX IX_almacen_mermas_usuario ON dbo.almacen_mermas (registrado_por);
END
GO

-- ==============================================================================
-- 2. DATOS SEMILLA (ALMACENES, MOTIVOS DE MERMA, SECUENCIA Y ROLES)
-- ==============================================================================

;WITH SeedUbicaciones AS (
    SELECT 'ALM-CENTRAL' AS codigo, N'Almacén Central CIP Cusco'     AS nombre, N'Sede Institucional CIP Cusco — Piso 1' AS direccion UNION ALL
    SELECT 'ALM-EVENTOS',           N'Almacén de Eventos y Protocolo',          N'Auditorio Principal — Depósito Eventos' UNION ALL
    SELECT 'ALM-TI',                N'Almacén de Tecnología y Suministros TI',  N'Área de Sistemas e Informática'
)
INSERT INTO dbo.almacen_ubicaciones (codigo, nombre, direccion)
SELECT s.codigo, s.nombre, s.direccion
FROM SeedUbicaciones s
WHERE NOT EXISTS (SELECT 1 FROM dbo.almacen_ubicaciones t WHERE t.codigo = s.codigo);
GO

;WITH SeedMotivos AS (
    SELECT 'DETERIORO'     AS codigo, N'Deterioro físico'           AS nombre, N'Desgaste, envejecimiento o daño por almacenamiento prolongado' AS descripcion UNION ALL
    SELECT 'ROTURA',                  N'Rotura o daño en manipuleo',           N'Quiebre, golpe o daño accidental durante traslado o manipulación' UNION ALL
    SELECT 'HUMEDAD',                 N'Humedad o contaminación',              N'Afectación por humedad, filtraciones, plagas o agentes externos' UNION ALL
    SELECT 'VENCIMIENTO',             N'Vencimiento / Caducidad',              N'Producto vencido o fuera de vida útil para su entrega o uso' UNION ALL
    SELECT 'DEFECTO_FABRICA',         N'Defecto de fábrica',                   N'Falla de origen detectada en inspección interna' UNION ALL
    SELECT 'OBSOLESCENCIA',           N'Obsolescencia institucional',          N'Material con logotipo, formato o normativa desactualizada' UNION ALL
    SELECT 'OTRO',                    N'Otro motivo justificado',              N'Otra causal documentada detalladamente en la observación'
)
INSERT INTO dbo.almacen_motivos_merma (codigo, nombre, descripcion)
SELECT s.codigo, s.nombre, s.descripcion
FROM SeedMotivos s
WHERE NOT EXISTS (SELECT 1 FROM dbo.almacen_motivos_merma t WHERE t.codigo = s.codigo);
GO

IF NOT EXISTS (SELECT 1 FROM dbo.almacen_secuencias WHERE clave = 'MERMA')
BEGIN
    INSERT INTO dbo.almacen_secuencias (clave, prefijo, ultimo_numero, longitud_correlativo)
    VALUES ('MERMA', 'MRM', 0, 6);
END
GO

-- Agregar submódulo almacen/mermas al rol ALMACENERO si existe
IF EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.roles') AND type = 'U')
BEGIN
    UPDATE dbo.roles
    SET modulos = REPLACE(modulos, ']', ',"almacen/mermas"]'),
        updated_at = GETDATE()
    WHERE id = 'ALMACENERO'
      AND modulos NOT LIKE '%"almacen/mermas"%';
END
GO

-- ==============================================================================
-- 3. PROCEDIMIENTOS ALMACENADOS DE STOCK, KARDEX Y MERMAS
-- ==============================================================================

-- 3.1 Catálogos para Mermas (Almacenes + Motivos en 1 solo viaje)
CREATE OR ALTER PROCEDURE dbo.sp_almacen_listar_catalogos_mermas
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
        ISNULL((
            SELECT id, codigo, nombre, direccion, responsable
            FROM dbo.almacen_ubicaciones
            WHERE activo = 1
            ORDER BY id ASC
            FOR JSON PATH
        ), '[]') AS almacenes_json,
        ISNULL((
            SELECT id, codigo, nombre, descripcion
            FROM dbo.almacen_motivos_merma
            WHERE activo = 1
            ORDER BY id ASC
            FOR JSON PATH
        ), '[]') AS motivos_json;
END
GO

-- 3.2 Consultar Stock disponible por Almacén / Producto
CREATE OR ALTER PROCEDURE dbo.sp_almacen_consultar_stock
    @almacen_id  INT = NULL,
    @producto_id INT = NULL
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
        u.id AS almacen_id,
        u.codigo AS almacen_codigo,
        u.nombre AS almacen_nombre,
        p.id AS producto_id,
        p.codigo AS producto_codigo,
        p.nombre AS producto_nombre,
        ub.codigo_sunat AS unidad_base_codigo,
        ub.abreviatura AS unidad_base_abreviatura,
        ISNULL(s.stock_actual, 0) AS stock_actual,
        p.stock_minimo,
        s.updated_at AS ultima_actualizacion
    FROM dbo.almacen_productos p
    CROSS JOIN dbo.almacen_ubicaciones u
    INNER JOIN dbo.sunat_unidades_medida ub ON ub.id = p.unidad_base_id
    LEFT JOIN dbo.almacen_stock s ON s.producto_id = p.id AND s.almacen_id = u.id
    WHERE p.activo = 1
      AND u.activo = 1
      AND (@almacen_id IS NULL OR u.id = @almacen_id)
      AND (@producto_id IS NULL OR p.id = @producto_id)
    ORDER BY u.id ASC, p.nombre ASC;
END
GO

-- 3.3 Registrar Ingreso de Stock (en cualquier unidad configurada -> convierte automáticamente a unidad base)
CREATE OR ALTER PROCEDURE dbo.sp_almacen_registrar_ingreso_stock
    @almacen_id       INT,
    @producto_id      INT,
    @unidad_medida_id INT,
    @cantidad         DECIMAL(14,4),
    @observacion      NVARCHAR(1000) = NULL,
    @usuario_id       NVARCHAR(36) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    IF @cantidad IS NULL OR @cantidad <= 0
        THROW 51060, N'La cantidad de ingreso debe ser mayor a cero.', 1;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_ubicaciones WHERE id = @almacen_id AND activo = 1)
        THROW 51061, N'El almacén o ubicación seleccionado no existe o está inactivo.', 1;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_productos WHERE id = @producto_id AND activo = 1)
        THROW 51062, N'El producto seleccionado no existe o está dado de baja.', 1;

    DECLARE @factor DECIMAL(14,4);
    SELECT @factor = factor_conversion
    FROM dbo.almacen_producto_unidades
    WHERE producto_id = @producto_id AND unidad_medida_id = @unidad_medida_id AND activo = 1;

    IF @factor IS NULL
        THROW 51063, N'La unidad de medida seleccionada no pertenece a las conversiones del producto.', 1;

    DECLARE @cantidad_base DECIMAL(14,4) = ROUND(@cantidad * @factor, 4);
    DECLARE @usuario_uid UNIQUEIDENTIFIER = TRY_CONVERT(UNIQUEIDENTIFIER, @usuario_id);
    IF @usuario_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE id = @usuario_uid)
        SET @usuario_uid = NULL;

    DECLARE @stock_anterior DECIMAL(14,4) = 0;
    DECLARE @stock_posterior DECIMAL(14,4) = 0;
    DECLARE @movimiento_id INT;

    BEGIN TRANSACTION;
    BEGIN TRY
        IF EXISTS (SELECT 1 FROM dbo.almacen_stock WITH (UPDLOCK, HOLDLOCK) WHERE almacen_id = @almacen_id AND producto_id = @producto_id)
        BEGIN
            SELECT @stock_anterior = stock_actual
            FROM dbo.almacen_stock WITH (UPDLOCK, HOLDLOCK)
            WHERE almacen_id = @almacen_id AND producto_id = @producto_id;

            SET @stock_posterior = @stock_anterior + @cantidad_base;

            UPDATE dbo.almacen_stock
            SET stock_actual = @stock_posterior, updated_at = GETDATE()
            WHERE almacen_id = @almacen_id AND producto_id = @producto_id;
        END
        ELSE
        BEGIN
            SET @stock_anterior = 0;
            SET @stock_posterior = @cantidad_base;

            INSERT INTO dbo.almacen_stock (almacen_id, producto_id, stock_actual)
            VALUES (@almacen_id, @producto_id, @stock_posterior);
        END

        INSERT INTO dbo.almacen_movimientos (
            almacen_id, producto_id, tipo_movimiento, referencia_tipo, referencia_id,
            unidad_medida_id, cantidad_movimiento, factor_conversion, cantidad_base,
            variacion_stock, stock_anterior, stock_posterior, observacion, usuario_id
        )
        VALUES (
            @almacen_id, @producto_id, 'INGRESO', 'INGRESO_STOCK', NULL,
            @unidad_medida_id, @cantidad, @factor, @cantidad_base,
            @cantidad_base, @stock_anterior, @stock_posterior,
            ISNULL(NULLIF(LTRIM(RTRIM(@observacion)), ''), N'Ingreso de inventario al almacén'),
            @usuario_uid
        );

        SET @movimiento_id = SCOPE_IDENTITY();
        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH

    SELECT
        @movimiento_id AS movimiento_id,
        @almacen_id AS almacen_id,
        @producto_id AS producto_id,
        @cantidad AS cantidad_ingresada,
        @factor AS factor_conversion,
        @cantidad_base AS cantidad_base,
        @stock_anterior AS stock_anterior,
        @stock_posterior AS stock_actual;
END
GO

-- 3.4 Obtener Detalle Completo de una Merma (incluye movimientos de Kardex y stock actual en 1 viaje)
CREATE OR ALTER PROCEDURE dbo.sp_almacen_obtener_merma_detalle
    @merma_id INT
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
        m.id,
        m.codigo,
        m.almacen_id,
        al.codigo AS almacen_codigo,
        al.nombre AS almacen_nombre,
        m.producto_id,
        p.codigo AS producto_codigo,
        p.codigo_barras AS producto_codigo_barras,
        p.nombre AS producto_nombre,
        p.activo AS producto_activo,
        m.unidad_medida_id,
        um.codigo_sunat AS unidad_codigo,
        um.nombre AS unidad_nombre,
        um.abreviatura AS unidad_abreviatura,
        ub.codigo_sunat AS unidad_base_codigo,
        ub.nombre AS unidad_base_nombre,
        ub.abreviatura AS unidad_base_abreviatura,
        m.motivo_merma_id,
        mm.codigo AS motivo_codigo,
        mm.nombre AS motivo_nombre,
        m.cantidad,
        m.factor_conversion,
        m.cantidad_base,
        m.observacion,
        m.estado,
        m.fecha_merma,
        m.movimiento_descuento_id,
        m.movimiento_reversion_id,
        m.motivo_anulacion,
        CAST(m.registrado_por AS NVARCHAR(36)) AS registrado_por,
        ur.nombre_completo AS registrado_por_nombre,
        CAST(m.confirmado_por AS NVARCHAR(36)) AS confirmado_por,
        uc.nombre_completo AS confirmado_por_nombre,
        m.confirmado_at,
        CAST(m.anulado_por AS NVARCHAR(36)) AS anulado_por,
        ua.nombre_completo AS anulado_por_nombre,
        m.anulado_at,
        m.created_at,
        m.updated_at,
        ISNULL(st.stock_actual, 0) AS stock_disponible_actual,
        ISNULL((
            SELECT
                mv.id,
                mv.tipo_movimiento AS tipoMovimiento,
                mv.referencia_tipo AS referenciaTipo,
                mv.referencia_id AS referenciaId,
                mv.cantidad_movimiento AS cantidadMovimiento,
                umv.codigo_sunat AS unidadCodigo,
                umv.abreviatura AS unidadAbreviatura,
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
            INNER JOIN dbo.sunat_unidades_medida umv ON umv.id = mv.unidad_medida_id
            LEFT JOIN dbo.usuarios umov ON umov.id = mv.usuario_id
            WHERE mv.referencia_tipo = 'MERMA'
              AND mv.referencia_id = m.id
            ORDER BY mv.id ASC
            FOR JSON PATH
        ), '[]') AS movimientos_json
    FROM dbo.almacen_mermas m
    INNER JOIN dbo.almacen_ubicaciones al ON al.id = m.almacen_id
    INNER JOIN dbo.almacen_productos p ON p.id = m.producto_id
    INNER JOIN dbo.sunat_unidades_medida um ON um.id = m.unidad_medida_id
    INNER JOIN dbo.sunat_unidades_medida ub ON ub.id = p.unidad_base_id
    INNER JOIN dbo.almacen_motivos_merma mm ON mm.id = m.motivo_merma_id
    LEFT JOIN dbo.almacen_stock st ON st.almacen_id = m.almacen_id AND st.producto_id = m.producto_id
    LEFT JOIN dbo.usuarios ur ON ur.id = m.registrado_por
    LEFT JOIN dbo.usuarios uc ON uc.id = m.confirmado_por
    LEFT JOIN dbo.usuarios ua ON ua.id = m.anulado_por
    WHERE m.id = @merma_id;
END
GO

-- 3.5 Confirmar Merma (ATÓMICO: bloquea stock, valida disponibilidad, descuenta, genera Kardex MERMA)
CREATE OR ALTER PROCEDURE dbo.sp_almacen_confirmar_merma
    @merma_id   INT,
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
        DECLARE @almacen_id INT, @producto_id INT, @unidad_id INT, @cantidad DECIMAL(14,4),
                @factor DECIMAL(14,4), @cantidad_base DECIMAL(14,4), @estado VARCHAR(20),
                @observacion NVARCHAR(1000), @codigo_merma VARCHAR(30);

        SELECT
            @almacen_id = almacen_id,
            @producto_id = producto_id,
            @unidad_id = unidad_medida_id,
            @cantidad = cantidad,
            @factor = factor_conversion,
            @cantidad_base = cantidad_base,
            @estado = estado,
            @observacion = observacion,
            @codigo_merma = codigo
        FROM dbo.almacen_mermas WITH (UPDLOCK, HOLDLOCK)
        WHERE id = @merma_id;

        IF @estado IS NULL
            THROW 51064, N'La merma solicitada no existe.', 1;

        IF @estado <> 'BORRADOR'
        BEGIN
            DECLARE @msg_est NVARCHAR(300) = N'Solo se pueden confirmar mermas en estado BORRADOR (estado actual: ' + @estado + N').';
            THROW 51065, @msg_est, 1;
        END

        IF NOT EXISTS (SELECT 1 FROM dbo.almacen_ubicaciones WHERE id = @almacen_id AND activo = 1)
            THROW 51061, N'El almacén asociado a la merma no se encuentra activo.', 1;

        IF NOT EXISTS (SELECT 1 FROM dbo.almacen_productos WHERE id = @producto_id AND activo = 1)
            THROW 51062, N'El producto asociado a la merma se encuentra dado de baja.', 1;

        DECLARE @abrev_base VARCHAR(20), @nombre_almacen NVARCHAR(150);
        SELECT @abrev_base = ub.abreviatura
        FROM dbo.almacen_productos p
        INNER JOIN dbo.sunat_unidades_medida ub ON ub.id = p.unidad_base_id
        WHERE p.id = @producto_id;

        SELECT @nombre_almacen = nombre FROM dbo.almacen_ubicaciones WHERE id = @almacen_id;

        -- Bloqueo exclusivo de stock para evitar condiciones de carrera y stock negativo
        DECLARE @stock_anterior DECIMAL(14,4) = 0;
        SELECT @stock_anterior = stock_actual
        FROM dbo.almacen_stock WITH (UPDLOCK, HOLDLOCK)
        WHERE almacen_id = @almacen_id AND producto_id = @producto_id;

        IF @stock_anterior IS NULL SET @stock_anterior = 0;

        IF @stock_anterior < @cantidad_base
        BEGIN
            DECLARE @msg_stk NVARCHAR(400) = N'Stock insuficiente en "' + @nombre_almacen
                + N'". Disponible: ' + FORMAT(@stock_anterior, '0.####') + N' ' + @abrev_base
                + N', requerido por la merma: ' + FORMAT(@cantidad_base, '0.####') + N' ' + @abrev_base
                + N'. No se permite dejar stock negativo.';
            THROW 51066, @msg_stk, 1;
        END

        DECLARE @stock_posterior DECIMAL(14,4) = @stock_anterior - @cantidad_base;
        DECLARE @usuario_uid UNIQUEIDENTIFIER = TRY_CONVERT(UNIQUEIDENTIFIER, @usuario_id);
        IF @usuario_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE id = @usuario_uid)
            SET @usuario_uid = NULL;

        -- 1. Descontar stock atómicamente
        UPDATE dbo.almacen_stock
        SET stock_actual = @stock_posterior,
            updated_at = GETDATE()
        WHERE almacen_id = @almacen_id AND producto_id = @producto_id;

        -- 2. Registrar movimiento de inventario tipo MERMA
        INSERT INTO dbo.almacen_movimientos (
            almacen_id, producto_id, tipo_movimiento, referencia_tipo, referencia_id,
            unidad_medida_id, cantidad_movimiento, factor_conversion, cantidad_base,
            variacion_stock, stock_anterior, stock_posterior, observacion, usuario_id
        )
        VALUES (
            @almacen_id, @producto_id, 'MERMA', 'MERMA', @merma_id,
            @unidad_id, @cantidad, @factor, @cantidad_base,
            -@cantidad_base, @stock_anterior, @stock_posterior,
            N'Descuento por merma ' + @codigo_merma + N': ' + @observacion,
            @usuario_uid
        );

        DECLARE @mov_id INT = SCOPE_IDENTITY();

        -- 3. Confirmar registro de merma
        UPDATE dbo.almacen_mermas
        SET estado = 'CONFIRMADA',
            movimiento_descuento_id = @mov_id,
            confirmado_por = @usuario_uid,
            confirmado_at = GETDATE(),
            updated_at = GETDATE()
        WHERE id = @merma_id;

        IF @tran_propia = 1
            COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF @tran_propia = 1 AND XACT_STATE() <> 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH

    IF @tran_propia = 1
        EXEC dbo.sp_almacen_obtener_merma_detalle @merma_id = @merma_id;
END
GO

-- 3.6 Registrar Merma (en BORRADOR o confirmada atómicamente en una sola transacción)
CREATE OR ALTER PROCEDURE dbo.sp_almacen_registrar_merma
    @almacen_id               INT,
    @producto_id              INT,
    @unidad_medida_id         INT,
    @motivo_merma_id          INT,
    @cantidad                 DECIMAL(14,4),
    @observacion              NVARCHAR(1000),
    @fecha_merma              DATETIME2 = NULL,
    @confirmar_inmediatamente BIT = 0,
    @usuario_id               NVARCHAR(36) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    SET @observacion = LTRIM(RTRIM(ISNULL(@observacion, '')));

    IF @cantidad IS NULL OR @cantidad <= 0
        THROW 51060, N'La cantidad de merma debe ser estrictamente mayor a cero.', 1;

    IF LEN(@observacion) < 5
        THROW 51068, N'La observación explicando el motivo de la merma es obligatoria (mínimo 5 caracteres).', 1;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_ubicaciones WHERE id = @almacen_id AND activo = 1)
        THROW 51061, N'El almacén o ubicación seleccionado no existe o está inactivo.', 1;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_productos WHERE id = @producto_id AND activo = 1)
        THROW 51062, N'El producto seleccionado no existe o está dado de baja.', 1;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_motivos_merma WHERE id = @motivo_merma_id AND activo = 1)
        THROW 51069, N'El motivo de merma seleccionado no existe o está inactivo.', 1;

    DECLARE @factor DECIMAL(14,4);
    SELECT @factor = factor_conversion
    FROM dbo.almacen_producto_unidades
    WHERE producto_id = @producto_id AND unidad_medida_id = @unidad_medida_id AND activo = 1;

    IF @factor IS NULL
        THROW 51063, N'La unidad de medida seleccionada no está registrada en las conversiones de este producto.', 1;

    DECLARE @cantidad_base DECIMAL(14,4) = dbo.fn_almacen_convertir_a_unidad_minima(@producto_id, @cantidad, @unidad_medida_id);
    DECLARE @usuario_uid UNIQUEIDENTIFIER = TRY_CONVERT(UNIQUEIDENTIFIER, @usuario_id);
    IF @usuario_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE id = @usuario_uid)
        SET @usuario_uid = NULL;

    DECLARE @nuevo_num INT, @prefijo VARCHAR(10), @longitud INT, @codigo_merma VARCHAR(30), @merma_id INT;

    BEGIN TRANSACTION;
    BEGIN TRY
        SELECT
            @nuevo_num = ultimo_numero + 1,
            @prefijo = prefijo,
            @longitud = longitud_correlativo
        FROM dbo.almacen_secuencias WITH (UPDLOCK, HOLDLOCK)
        WHERE clave = 'MERMA';

        IF @nuevo_num IS NULL
        BEGIN
            INSERT INTO dbo.almacen_secuencias (clave, prefijo, ultimo_numero, longitud_correlativo)
            VALUES ('MERMA', 'MRM', 1, 6);
            SET @nuevo_num = 1; SET @prefijo = 'MRM'; SET @longitud = 6;
        END
        ELSE
        BEGIN
            UPDATE dbo.almacen_secuencias
            SET ultimo_numero = @nuevo_num, updated_at = GETDATE()
            WHERE clave = 'MERMA';
        END

        SET @codigo_merma = @prefijo + '-' + RIGHT(REPLICATE('0', @longitud) + CAST(@nuevo_num AS VARCHAR(12)), @longitud);

        INSERT INTO dbo.almacen_mermas (
            codigo, almacen_id, producto_id, unidad_medida_id, motivo_merma_id,
            cantidad, factor_conversion, cantidad_base, observacion,
            estado, fecha_merma, registrado_por
        )
        VALUES (
            @codigo_merma, @almacen_id, @producto_id, @unidad_medida_id, @motivo_merma_id,
            @cantidad, @factor, @cantidad_base, @observacion,
            'BORRADOR', ISNULL(@fecha_merma, GETDATE()), @usuario_uid
        );

        SET @merma_id = SCOPE_IDENTITY();

        -- Si se solicitó confirmar inmediatamente, todo ocurre en la MISMA transacción atómica
        IF @confirmar_inmediatamente = 1
        BEGIN
            EXEC dbo.sp_almacen_confirmar_merma
                @merma_id = @merma_id,
                @usuario_id = @usuario_id;
        END

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH

    EXEC dbo.sp_almacen_obtener_merma_detalle @merma_id = @merma_id;
END
GO

-- 3.7 Editar Merma (SOLO permitido en estado BORRADOR)
CREATE OR ALTER PROCEDURE dbo.sp_almacen_editar_merma
    @merma_id         INT,
    @almacen_id       INT,
    @producto_id      INT,
    @unidad_medida_id INT,
    @motivo_merma_id  INT,
    @cantidad         DECIMAL(14,4),
    @observacion      NVARCHAR(1000),
    @fecha_merma      DATETIME2 = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @estado VARCHAR(20);
    SELECT @estado = estado FROM dbo.almacen_mermas WHERE id = @merma_id;

    IF @estado IS NULL
        THROW 51064, N'La merma solicitada no existe.', 1;

    IF @estado <> 'BORRADOR'
        THROW 51065, N'Solo se pueden editar mermas que se encuentren en estado BORRADOR.', 1;

    SET @observacion = LTRIM(RTRIM(ISNULL(@observacion, '')));

    IF @cantidad IS NULL OR @cantidad <= 0
        THROW 51060, N'La cantidad de merma debe ser estrictamente mayor a cero.', 1;

    IF LEN(@observacion) < 5
        THROW 51068, N'La observación explicando el motivo de la merma es obligatoria (mínimo 5 caracteres).', 1;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_ubicaciones WHERE id = @almacen_id AND activo = 1)
        THROW 51061, N'El almacén o ubicación seleccionado no existe o está inactivo.', 1;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_productos WHERE id = @producto_id AND activo = 1)
        THROW 51062, N'El producto seleccionado no existe o está dado de baja.', 1;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_motivos_merma WHERE id = @motivo_merma_id AND activo = 1)
        THROW 51069, N'El motivo de merma seleccionado no existe o está inactivo.', 1;

    DECLARE @factor DECIMAL(14,4);
    SELECT @factor = factor_conversion
    FROM dbo.almacen_producto_unidades
    WHERE producto_id = @producto_id AND unidad_medida_id = @unidad_medida_id AND activo = 1;

    IF @factor IS NULL
        THROW 51063, N'La unidad de medida seleccionada no está registrada en las conversiones de este producto.', 1;

    DECLARE @cantidad_base DECIMAL(14,4) = dbo.fn_almacen_convertir_a_unidad_minima(@producto_id, @cantidad, @unidad_medida_id);

    UPDATE dbo.almacen_mermas
    SET almacen_id = @almacen_id,
        producto_id = @producto_id,
        unidad_medida_id = @unidad_medida_id,
        motivo_merma_id = @motivo_merma_id,
        cantidad = @cantidad,
        factor_conversion = @factor,
        cantidad_base = @cantidad_base,
        observacion = @observacion,
        fecha_merma = ISNULL(@fecha_merma, fecha_merma),
        updated_at = GETDATE()
    WHERE id = @merma_id;

    EXEC dbo.sp_almacen_obtener_merma_detalle @merma_id = @merma_id;
END
GO

-- 3.8 Anular Merma (si estaba CONFIRMADA, revierte stock atómicamente y genera movimiento REVERSION_MERMA)
CREATE OR ALTER PROCEDURE dbo.sp_almacen_anular_merma
    @merma_id         INT,
    @motivo_anulacion NVARCHAR(500),
    @usuario_id       NVARCHAR(36) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    SET @motivo_anulacion = LTRIM(RTRIM(ISNULL(@motivo_anulacion, '')));
    IF LEN(@motivo_anulacion) < 5
        THROW 51070, N'Debe especificar un motivo de anulación de al menos 5 caracteres.', 1;

    DECLARE @usuario_uid UNIQUEIDENTIFIER = TRY_CONVERT(UNIQUEIDENTIFIER, @usuario_id);
    IF @usuario_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE id = @usuario_uid)
        SET @usuario_uid = NULL;

    BEGIN TRANSACTION;
    BEGIN TRY
        DECLARE @almacen_id INT, @producto_id INT, @unidad_id INT, @cantidad DECIMAL(14,4),
                @factor DECIMAL(14,4), @cantidad_base DECIMAL(14,4), @estado VARCHAR(20),
                @codigo_merma VARCHAR(30);

        SELECT
            @almacen_id = almacen_id,
            @producto_id = producto_id,
            @unidad_id = unidad_medida_id,
            @cantidad = cantidad,
            @factor = factor_conversion,
            @cantidad_base = cantidad_base,
            @estado = estado,
            @codigo_merma = codigo
        FROM dbo.almacen_mermas WITH (UPDLOCK, HOLDLOCK)
        WHERE id = @merma_id;

        IF @estado IS NULL
            THROW 51064, N'La merma solicitada no existe.', 1;

        IF @estado = 'ANULADA'
            THROW 51067, N'Esta merma ya se encuentra anulada.', 1;

        DECLARE @mov_reversion_id INT = NULL;

        IF @estado = 'CONFIRMADA'
        BEGIN
            DECLARE @stock_anterior DECIMAL(14,4) = 0;
            DECLARE @stock_posterior DECIMAL(14,4) = 0;

            IF EXISTS (SELECT 1 FROM dbo.almacen_stock WITH (UPDLOCK, HOLDLOCK) WHERE almacen_id = @almacen_id AND producto_id = @producto_id)
            BEGIN
                SELECT @stock_anterior = stock_actual
                FROM dbo.almacen_stock WITH (UPDLOCK, HOLDLOCK)
                WHERE almacen_id = @almacen_id AND producto_id = @producto_id;

                SET @stock_posterior = @stock_anterior + @cantidad_base;

                UPDATE dbo.almacen_stock
                SET stock_actual = @stock_posterior, updated_at = GETDATE()
                WHERE almacen_id = @almacen_id AND producto_id = @producto_id;
            END
            ELSE
            BEGIN
                SET @stock_anterior = 0;
                SET @stock_posterior = @cantidad_base;
                INSERT INTO dbo.almacen_stock (almacen_id, producto_id, stock_actual)
                VALUES (@almacen_id, @producto_id, @stock_posterior);
            END

            INSERT INTO dbo.almacen_movimientos (
                almacen_id, producto_id, tipo_movimiento, referencia_tipo, referencia_id,
                unidad_medida_id, cantidad_movimiento, factor_conversion, cantidad_base,
                variacion_stock, stock_anterior, stock_posterior, observacion, usuario_id
            )
            VALUES (
                @almacen_id, @producto_id, 'REVERSION_MERMA', 'MERMA', @merma_id,
                @unidad_id, @cantidad, @factor, @cantidad_base,
                @cantidad_base, @stock_anterior, @stock_posterior,
                N'Reversión por anulación de merma ' + @codigo_merma + N': ' + @motivo_anulacion,
                @usuario_uid
            );

            SET @mov_reversion_id = SCOPE_IDENTITY();
        END

        UPDATE dbo.almacen_mermas
        SET estado = 'ANULADA',
            motivo_anulacion = @motivo_anulacion,
            movimiento_reversion_id = @mov_reversion_id,
            anulado_por = @usuario_uid,
            anulado_at = GETDATE(),
            updated_at = GETDATE()
        WHERE id = @merma_id;

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH

    EXEC dbo.sp_almacen_obtener_merma_detalle @merma_id = @merma_id;
END
GO

-- 3.9 Listado Paginado de Mermas con Filtros Combinados (Fecha, Producto, Usuario, Almacén, Motivo, Estado)
CREATE OR ALTER PROCEDURE dbo.sp_almacen_listar_mermas
    @search          NVARCHAR(200) = NULL,
    @almacen_id      INT = NULL,
    @producto_id     INT = NULL,
    @motivo_merma_id INT = NULL,
    @usuario_id      NVARCHAR(36) = NULL,
    @estado          VARCHAR(20) = 'TODOS',
    @fecha_desde     DATE = NULL,
    @fecha_hasta     DATE = NULL,
    @page            INT = 1,
    @limit           INT = 10
AS
BEGIN
    SET NOCOUNT ON;

    IF @page IS NULL OR @page < 1 SET @page = 1;
    IF @limit IS NULL OR @limit < 1 SET @limit = 10;
    IF @limit > 500 SET @limit = 500;

    SET @search = NULLIF(LTRIM(RTRIM(ISNULL(@search, ''))), '');
    SET @estado = UPPER(LTRIM(RTRIM(ISNULL(@estado, 'TODOS'))));
    DECLARE @usuario_uid UNIQUEIDENTIFIER = TRY_CONVERT(UNIQUEIDENTIFIER, @usuario_id);
    DECLARE @offset INT = (@page - 1) * @limit;

    SELECT
        m.id,
        m.codigo,
        m.almacen_id,
        al.codigo AS almacen_codigo,
        al.nombre AS almacen_nombre,
        m.producto_id,
        p.codigo AS producto_codigo,
        p.nombre AS producto_nombre,
        m.unidad_medida_id,
        um.codigo_sunat AS unidad_codigo,
        um.abreviatura AS unidad_abreviatura,
        ub.abreviatura AS unidad_base_abreviatura,
        m.motivo_merma_id,
        mm.codigo AS motivo_codigo,
        mm.nombre AS motivo_nombre,
        m.cantidad,
        m.factor_conversion,
        m.cantidad_base,
        m.observacion,
        m.estado,
        m.fecha_merma,
        m.movimiento_descuento_id,
        m.movimiento_reversion_id,
        CAST(m.registrado_por AS NVARCHAR(36)) AS registrado_por,
        ur.nombre_completo AS registrado_por_nombre,
        m.confirmado_at,
        m.anulado_at,
        m.created_at,
        COUNT(1) OVER() AS total_registros
    FROM dbo.almacen_mermas m
    INNER JOIN dbo.almacen_ubicaciones al ON al.id = m.almacen_id
    INNER JOIN dbo.almacen_productos p ON p.id = m.producto_id
    INNER JOIN dbo.sunat_unidades_medida um ON um.id = m.unidad_medida_id
    INNER JOIN dbo.sunat_unidades_medida ub ON ub.id = p.unidad_base_id
    INNER JOIN dbo.almacen_motivos_merma mm ON mm.id = m.motivo_merma_id
    LEFT JOIN dbo.usuarios ur ON ur.id = m.registrado_por
    WHERE (@almacen_id IS NULL OR m.almacen_id = @almacen_id)
      AND (@producto_id IS NULL OR m.producto_id = @producto_id)
      AND (@motivo_merma_id IS NULL OR m.motivo_merma_id = @motivo_merma_id)
      AND (@usuario_uid IS NULL OR m.registrado_por = @usuario_uid)
      AND (@estado = 'TODOS' OR m.estado = @estado)
      AND (@fecha_desde IS NULL OR CAST(m.fecha_merma AS DATE) >= @fecha_desde)
      AND (@fecha_hasta IS NULL OR CAST(m.fecha_merma AS DATE) <= @fecha_hasta)
      AND (
            @search IS NULL
            OR m.codigo LIKE '%' + @search + '%'
            OR p.codigo LIKE '%' + @search + '%'
            OR p.nombre LIKE '%' + @search + '%'
            OR m.observacion LIKE '%' + @search + '%'
            OR mm.nombre LIKE '%' + @search + '%'
          )
    ORDER BY m.fecha_merma DESC, m.id DESC
    OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;
END
GO

PRINT 'Migración 041_almacen_mermas_stock_kardex aplicada correctamente en DBCIPBeneficios.';
GO
