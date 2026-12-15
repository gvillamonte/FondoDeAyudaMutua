-- ==============================================================================
-- MIGRACIÓN 049: SEPARACIÓN DE LOCALES Y ALMACENES (1 LOCAL -> 1 ALMACÉN),
--                KARDEX INTEGRAL, TRANSFERENCIAS ENTRE ALMACENES POR CASOS
--                Y CONTROL DE DISTINTIVOS POR LOCAL
-- Base de datos: DBCIPBeneficios (SQL Server — 3FN)
-- Idempotente: segura de ejecutar múltiples veces.
-- ==============================================================================

USE DBCIPBeneficios;
GO

SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET NOCOUNT ON;
GO

-- ==============================================================================
-- 1. TABLAS NORMALIZADAS 3FN DE LOCALES (SEPARADAS DE ALMACENES)
-- ==============================================================================

IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.locales') AND type = 'U')
BEGIN
    CREATE TABLE dbo.locales (
        id              INT IDENTITY(1,1) NOT NULL,
        codigo          VARCHAR(20)       NOT NULL,
        nombre          NVARCHAR(150)     NOT NULL,
        alcance         VARCHAR(30)       NOT NULL CONSTRAINT DF_locales_alcance DEFAULT ('SEDE_CUSCO'),
        direccion       NVARCHAR(300)     NULL,
        responsable     NVARCHAR(150)     NULL,
        telefono        VARCHAR(40)       NULL,
        almacen_id      INT               NULL, -- 1 Local -> 1 Almacén asignado
        activo          BIT               NOT NULL CONSTRAINT DF_locales_activo DEFAULT (1),
        actualizado_por UNIQUEIDENTIFIER  NULL,
        created_at      DATETIME2         NOT NULL CONSTRAINT DF_locales_created DEFAULT (GETDATE()),
        updated_at      DATETIME2         NOT NULL CONSTRAINT DF_locales_updated DEFAULT (GETDATE()),

        CONSTRAINT PK_locales PRIMARY KEY CLUSTERED (id),
        CONSTRAINT UQ_locales_codigo UNIQUE (codigo),
        CONSTRAINT UQ_locales_nombre UNIQUE (nombre),
        CONSTRAINT FK_locales_almacen_ubicaciones
            FOREIGN KEY (almacen_id) REFERENCES dbo.almacen_ubicaciones(id),
        CONSTRAINT FK_locales_usuarios_editor
            FOREIGN KEY (actualizado_por) REFERENCES dbo.usuarios(id)
    );

    CREATE INDEX IX_locales_activo_nombre ON dbo.locales (activo, nombre);
    CREATE INDEX IX_locales_almacen_id ON dbo.locales (almacen_id, activo);
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.local_direcciones') AND type = 'U')
BEGIN
    CREATE TABLE dbo.local_direcciones (
        id            INT IDENTITY(1,1) NOT NULL,
        local_id      INT               NOT NULL,
        etiqueta      NVARCHAR(80)      NOT NULL CONSTRAINT DF_local_dir_etiqueta DEFAULT (N'Dirección Principal'),
        es_principal  BIT               NOT NULL CONSTRAINT DF_local_dir_principal DEFAULT (0),
        calle         NVARCHAR(200)     NOT NULL,
        numero        VARCHAR(30)       NOT NULL,
        interior      VARCHAR(50)       NULL,
        referencia    NVARCHAR(300)     NULL,
        distrito      NVARCHAR(100)     NOT NULL,
        provincia     NVARCHAR(100)     NOT NULL,
        pais          NVARCHAR(80)      NOT NULL CONSTRAINT DF_local_dir_pais DEFAULT (N'Perú'),
        codigo_postal VARCHAR(20)       NULL,
        activo        BIT               NOT NULL CONSTRAINT DF_local_dir_activo DEFAULT (1),
        created_at    DATETIME2         NOT NULL CONSTRAINT DF_local_dir_created DEFAULT (GETDATE()),
        updated_at    DATETIME2         NOT NULL CONSTRAINT DF_local_dir_updated DEFAULT (GETDATE()),

        CONSTRAINT PK_local_direcciones PRIMARY KEY CLUSTERED (id),
        CONSTRAINT CK_local_dir_obligatorios CHECK (
            LEN(LTRIM(RTRIM(calle))) >= 2 AND
            LEN(LTRIM(RTRIM(numero))) >= 1 AND
            LEN(LTRIM(RTRIM(distrito))) >= 2 AND
            LEN(LTRIM(RTRIM(provincia))) >= 2 AND
            LEN(LTRIM(RTRIM(pais))) >= 2
        ),
        CONSTRAINT FK_local_direcciones_locales
            FOREIGN KEY (local_id) REFERENCES dbo.locales(id) ON DELETE CASCADE
    );

    CREATE INDEX IX_local_dir_local ON dbo.local_direcciones (local_id, activo, es_principal DESC);
    CREATE UNIQUE INDEX UX_local_dir_principal
        ON dbo.local_direcciones (local_id)
        WHERE es_principal = 1 AND activo = 1;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.local_historial') AND type = 'U')
BEGIN
    CREATE TABLE dbo.local_historial (
        id                      INT IDENTITY(1,1) NOT NULL,
        local_id                INT               NOT NULL,
        accion                  VARCHAR(30)       NOT NULL,
        usuario_id              UNIQUEIDENTIFIER  NULL,
        valores_anteriores_json NVARCHAR(MAX)     NULL,
        valores_nuevos_json     NVARCHAR(MAX)     NOT NULL,
        resumen_cambio          NVARCHAR(500)     NULL,
        ip_address              VARCHAR(45)       NULL,
        created_at              DATETIME2         NOT NULL CONSTRAINT DF_local_hist_created DEFAULT (GETDATE()),

        CONSTRAINT PK_local_historial PRIMARY KEY CLUSTERED (id),
        CONSTRAINT CK_local_historial_accion CHECK (accion IN ('CREATE', 'UPDATE', 'CAMBIO_ESTADO', 'ASIGNACION_ALMACEN')),
        CONSTRAINT FK_local_historial_locales
            FOREIGN KEY (local_id) REFERENCES dbo.locales(id),
        CONSTRAINT FK_local_historial_usuarios
            FOREIGN KEY (usuario_id) REFERENCES dbo.usuarios(id)
    );

    CREATE INDEX IX_local_hist_local_fecha ON dbo.local_historial (local_id, created_at DESC);
END
GO

-- ==============================================================================
-- 2. MIGRACIÓN IDEMPOTENTE DE REGISTROS tipo = 'LOCAL' DESDE almacen_ubicaciones
-- ==============================================================================

INSERT INTO dbo.locales (codigo, nombre, alcance, direccion, responsable, activo, actualizado_por, created_at, updated_at)
SELECT
    u.codigo, u.nombre, u.alcance, u.direccion, u.responsable, u.activo, u.actualizado_por, u.created_at, u.updated_at
FROM dbo.almacen_ubicaciones u
WHERE u.tipo = 'LOCAL'
  AND NOT EXISTS (SELECT 1 FROM dbo.locales l WHERE l.codigo = u.codigo);

-- Migrar direcciones de los locales migrados
INSERT INTO dbo.local_direcciones (
    local_id, etiqueta, es_principal, calle, numero, interior,
    referencia, distrito, provincia, pais, codigo_postal, activo, created_at, updated_at
)
SELECT
    l.id, d.etiqueta, d.es_principal, d.calle, d.numero, d.interior,
    d.referencia, d.distrito, d.provincia, d.pais, d.codigo_postal, d.activo, d.created_at, d.updated_at
FROM dbo.almacen_ubicaciones u
INNER JOIN dbo.locales l ON l.codigo = u.codigo
INNER JOIN dbo.almacen_ubicacion_direcciones d ON d.ubicacion_id = u.id
WHERE u.tipo = 'LOCAL'
  AND NOT EXISTS (SELECT 1 FROM dbo.local_direcciones ld WHERE ld.local_id = l.id);

-- Asegurar al menos 1 dirección principal para cualquier local sin dirección
INSERT INTO dbo.local_direcciones (
    local_id, etiqueta, es_principal, calle, numero, referencia, distrito, provincia, pais, codigo_postal, activo
)
SELECT
    l.id, N'Dirección Principal', 1,
    ISNULL(NULLIF(LTRIM(RTRIM(l.direccion)), ''), N'Urb. Larapa Grande'),
    'S/N', N'Sede institucional CIP Cusco', N'San Jerónimo', N'Cusco', N'Perú', '08006', 1
FROM dbo.locales l
WHERE NOT EXISTS (SELECT 1 FROM dbo.local_direcciones ld WHERE ld.local_id = l.id AND ld.activo = 1);

-- Migrar historial de los locales migrados
INSERT INTO dbo.local_historial (
    local_id, accion, usuario_id, valores_anteriores_json, valores_nuevos_json, resumen_cambio, ip_address, created_at
)
SELECT
    l.id, h.accion, h.usuario_id, h.valores_anteriores_json, h.valores_nuevos_json, h.resumen_cambio, h.ip_address, h.created_at
FROM dbo.almacen_ubicaciones u
INNER JOIN dbo.locales l ON l.codigo = u.codigo
INNER JOIN dbo.almacen_ubicacion_historial h ON h.ubicacion_id = u.id
WHERE u.tipo = 'LOCAL'
  AND NOT EXISTS (SELECT 1 FROM dbo.local_historial lh WHERE lh.local_id = l.id);

-- Asignación inicial por defecto: Local Sede Principal -> Almacén Central (si aún no tiene almacén)
DECLARE @alm_central_id INT = (
    SELECT TOP 1 id FROM dbo.almacen_ubicaciones
    WHERE codigo = 'ALM-CENTRAL' AND tipo = 'ALMACEN' AND activo = 1
);
IF @alm_central_id IS NOT NULL
BEGIN
    UPDATE dbo.locales
    SET almacen_id = @alm_central_id, updated_at = GETDATE()
    WHERE codigo = 'LOC-SEDE-CUSCO' AND almacen_id IS NULL;
END

-- Retirar limpiamente de almacen_ubicaciones los registros tipo = 'LOCAL' sin referencias en tablas de inventario
DELETE h
FROM dbo.almacen_ubicacion_historial h
INNER JOIN dbo.almacen_ubicaciones u ON u.id = h.ubicacion_id
WHERE u.tipo = 'LOCAL'
  AND NOT EXISTS (SELECT 1 FROM dbo.almacen_stock s WHERE s.almacen_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM dbo.almacen_movimientos m WHERE m.almacen_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM dbo.almacen_mermas me WHERE me.almacen_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM dbo.almacen_ingresos ig WHERE ig.almacen_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM dbo.distintivo_entregas de WHERE de.almacen_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM dbo.locales l2 WHERE l2.almacen_id = u.id);

DELETE u
FROM dbo.almacen_ubicaciones u
WHERE u.tipo = 'LOCAL'
  AND NOT EXISTS (SELECT 1 FROM dbo.almacen_stock s WHERE s.almacen_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM dbo.almacen_movimientos m WHERE m.almacen_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM dbo.almacen_mermas me WHERE me.almacen_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM dbo.almacen_ingresos ig WHERE ig.almacen_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM dbo.distintivo_entregas de WHERE de.almacen_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM dbo.locales l2 WHERE l2.almacen_id = u.id);

-- Si en algún entorno quedara un LOCAL con FK histórica, desactivarlo para que no se mezcle con almacenes activos
UPDATE dbo.almacen_ubicaciones
SET activo = 0
WHERE tipo = 'LOCAL' AND activo = 1;
GO

-- ==============================================================================
-- 3. EXTENDER CK_almacen_mov_tipo PARA TRANSFERENCIAS EN KARDEX
-- ==============================================================================

IF EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = 'CK_almacen_mov_tipo'
      AND parent_object_id = OBJECT_ID('dbo.almacen_movimientos')
)
BEGIN
    DECLARE @ckDef NVARCHAR(MAX);
    SELECT @ckDef = definition
    FROM sys.check_constraints
    WHERE name = 'CK_almacen_mov_tipo'
      AND parent_object_id = OBJECT_ID('dbo.almacen_movimientos');

    IF @ckDef NOT LIKE '%TRANSFERENCIA_SALIDA%'
    BEGIN
        ALTER TABLE dbo.almacen_movimientos DROP CONSTRAINT CK_almacen_mov_tipo;
        ALTER TABLE dbo.almacen_movimientos ADD
            CONSTRAINT CK_almacen_mov_tipo CHECK (
                tipo_movimiento IN (
                    'INGRESO',
                    'SALIDA',
                    'MERMA',
                    'REVERSION_MERMA',
                    'REVERSION_INGRESO',
                    'TRANSFERENCIA_SALIDA',
                    'TRANSFERENCIA_ENTRADA',
                    'REVERSION_TRANSFERENCIA',
                    'AJUSTE'
                )
            );
    END
END
GO

-- ==============================================================================
-- 4. CATÁLOGO DE MOTIVOS / CASOS DE TRANSFERENCIA Y TABLAS DE TRANSFERENCIAS
-- ==============================================================================

IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.almacen_motivos_transferencia') AND type = 'U')
BEGIN
    CREATE TABLE dbo.almacen_motivos_transferencia (
        id                     INT IDENTITY(1,1) NOT NULL,
        codigo                 VARCHAR(40)       NOT NULL,
        nombre                 NVARCHAR(120)     NOT NULL,
        descripcion            NVARCHAR(400)     NULL,
        requiere_local_destino BIT               NOT NULL CONSTRAINT DF_alm_mot_trf_req_loc DEFAULT (0),
        activo                 BIT               NOT NULL CONSTRAINT DF_alm_mot_trf_activo DEFAULT (1),
        created_at             DATETIME2         NOT NULL CONSTRAINT DF_alm_mot_trf_created DEFAULT (GETDATE()),
        updated_at             DATETIME2         NOT NULL CONSTRAINT DF_alm_mot_trf_updated DEFAULT (GETDATE()),

        CONSTRAINT PK_almacen_motivos_transferencia PRIMARY KEY CLUSTERED (id),
        CONSTRAINT UQ_almacen_motivos_transferencia_codigo UNIQUE (codigo),
        CONSTRAINT UQ_almacen_motivos_transferencia_nombre UNIQUE (nombre)
    );
END
GO

-- Sembrar catálogo institucional de casos/motivos de transferencia (idempotente)
MERGE dbo.almacen_motivos_transferencia AS target
USING (VALUES
    ('ABASTECIMIENTO_DISTINTIVOS', N'Abastecimiento de Campaña de Distintivos', N'Envío de distintivos (morrales, calendarios, becas, combos) desde Almacén Central hacia un almacén/local de entrega.', 1),
    ('REPOSICION_LOCAL',           N'Reposición de Stock a Local / Sede',       N'Reposición operativa de artículos o distintivos hacia el almacén asignado a un local.', 1),
    ('DEVOLUCION_CENTRAL',         N'Devolución de Sobrantes al Almacén Central', N'Retorno de stock sobrante o cierre de campaña desde el almacén de un local hacia el Almacén Central.', 0),
    ('REASIGNACION_LOCALES',       N'Reasignación entre Locales / Sedes',       N'Traslado de stock entre almacenes de distintos locales según demanda de atención.', 1),
    ('PRESTAMO_OPERATIVO',         N'Préstamo / Apoyo Operativo Temporal',      N'Traslado temporal de insumos o bienes entre almacenes para eventos o contingencias.', 0),
    ('OTRO',                       N'Otros Motivos Operativos',                 N'Transferencia interna por otro motivo debidamente sustentado en observaciones.', 0)
) AS src (codigo, nombre, descripcion, requiere_local_destino)
ON target.codigo = src.codigo
WHEN MATCHED THEN
    UPDATE SET nombre = src.nombre, descripcion = src.descripcion, requiere_local_destino = src.requiere_local_destino, updated_at = GETDATE()
WHEN NOT MATCHED THEN
    INSERT (codigo, nombre, descripcion, requiere_local_destino, activo)
    VALUES (src.codigo, src.nombre, src.descripcion, src.requiere_local_destino, 1);
GO

IF NOT EXISTS (SELECT 1 FROM dbo.almacen_secuencias WHERE clave = 'TRANSFERENCIA')
BEGIN
    INSERT INTO dbo.almacen_secuencias (clave, prefijo, ultimo_numero, longitud_correlativo)
    VALUES ('TRANSFERENCIA', 'TRF', 0, 6);
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.almacen_transferencias') AND type = 'U')
BEGIN
    CREATE TABLE dbo.almacen_transferencias (
        id                      INT IDENTITY(1,1) NOT NULL,
        codigo                  VARCHAR(30)       NOT NULL,
        almacen_origen_id       INT               NOT NULL,
        almacen_destino_id      INT               NOT NULL,
        motivo_transferencia_id INT               NOT NULL,
        local_destino_id        INT               NULL,
        fecha_transferencia     DATETIME2         NOT NULL CONSTRAINT DF_alm_trf_fecha DEFAULT (GETDATE()),
        referencia_documento    NVARCHAR(100)     NULL,
        observacion             NVARCHAR(1000)    NULL,
        estado                  VARCHAR(20)       NOT NULL CONSTRAINT DF_alm_trf_estado DEFAULT ('BORRADOR'),
        motivo_anulacion        NVARCHAR(500)     NULL,
        creado_por              UNIQUEIDENTIFIER  NULL,
        despachado_por          UNIQUEIDENTIFIER  NULL,
        despachado_at           DATETIME2         NULL,
        recibido_por            UNIQUEIDENTIFIER  NULL,
        recibido_at             DATETIME2         NULL,
        anulado_por             UNIQUEIDENTIFIER  NULL,
        anulado_at              DATETIME2         NULL,
        created_at              DATETIME2         NOT NULL CONSTRAINT DF_alm_trf_created DEFAULT (GETDATE()),
        updated_at              DATETIME2         NOT NULL CONSTRAINT DF_alm_trf_updated DEFAULT (GETDATE()),

        CONSTRAINT PK_almacen_transferencias PRIMARY KEY CLUSTERED (id),
        CONSTRAINT UQ_almacen_transferencias_codigo UNIQUE (codigo),
        CONSTRAINT CK_almacen_trf_origen_destino CHECK (almacen_origen_id <> almacen_destino_id),
        CONSTRAINT CK_almacen_trf_estado CHECK (estado IN ('BORRADOR', 'EN_TRANSITO', 'RECIBIDA', 'ANULADA')),
        CONSTRAINT FK_almacen_transferencias_origen
            FOREIGN KEY (almacen_origen_id) REFERENCES dbo.almacen_ubicaciones(id),
        CONSTRAINT FK_almacen_transferencias_destino
            FOREIGN KEY (almacen_destino_id) REFERENCES dbo.almacen_ubicaciones(id),
        CONSTRAINT FK_almacen_transferencias_motivo
            FOREIGN KEY (motivo_transferencia_id) REFERENCES dbo.almacen_motivos_transferencia(id),
        CONSTRAINT FK_almacen_transferencias_local_destino
            FOREIGN KEY (local_destino_id) REFERENCES dbo.locales(id),
        CONSTRAINT FK_almacen_transferencias_creado_por
            FOREIGN KEY (creado_por) REFERENCES dbo.usuarios(id),
        CONSTRAINT FK_almacen_transferencias_despachado_por
            FOREIGN KEY (despachado_por) REFERENCES dbo.usuarios(id),
        CONSTRAINT FK_almacen_transferencias_recibido_por
            FOREIGN KEY (recibido_por) REFERENCES dbo.usuarios(id),
        CONSTRAINT FK_almacen_transferencias_anulado_por
            FOREIGN KEY (anulado_por) REFERENCES dbo.usuarios(id)
    );

    CREATE INDEX IX_almacen_trf_estado_fecha ON dbo.almacen_transferencias (estado, fecha_transferencia DESC, almacen_origen_id, almacen_destino_id);
    CREATE INDEX IX_almacen_trf_motivo ON dbo.almacen_transferencias (motivo_transferencia_id);
    CREATE INDEX IX_almacen_trf_local_destino ON dbo.almacen_transferencias (local_destino_id);
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.almacen_transferencia_detalles') AND type = 'U')
BEGIN
    CREATE TABLE dbo.almacen_transferencia_detalles (
        id                              INT IDENTITY(1,1) NOT NULL,
        transferencia_id                INT               NOT NULL,
        producto_id                     INT               NOT NULL,
        unidad_medida_id                INT               NOT NULL,
        cantidad                        DECIMAL(14,4)     NOT NULL,
        factor_conversion               DECIMAL(14,4)     NOT NULL,
        cantidad_base                   DECIMAL(14,4)     NOT NULL,
        observacion                     NVARCHAR(500)     NULL,
        movimiento_salida_id            INT               NULL,
        movimiento_entrada_id           INT               NULL,
        movimiento_reversion_origen_id  INT               NULL,
        movimiento_reversion_destino_id INT               NULL,
        created_at                      DATETIME2         NOT NULL CONSTRAINT DF_alm_trf_det_created DEFAULT (GETDATE()),
        updated_at                      DATETIME2         NOT NULL CONSTRAINT DF_alm_trf_det_updated DEFAULT (GETDATE()),

        CONSTRAINT PK_almacen_transferencia_detalles PRIMARY KEY CLUSTERED (id),
        CONSTRAINT CK_almacen_trf_det_cant CHECK (cantidad > 0 AND factor_conversion > 0 AND cantidad_base > 0),
        CONSTRAINT FK_almacen_trf_det_transferencia
            FOREIGN KEY (transferencia_id) REFERENCES dbo.almacen_transferencias(id) ON DELETE CASCADE,
        CONSTRAINT FK_almacen_trf_det_producto
            FOREIGN KEY (producto_id) REFERENCES dbo.almacen_productos(id),
        CONSTRAINT FK_almacen_trf_det_unidad
            FOREIGN KEY (unidad_medida_id) REFERENCES dbo.sunat_unidades_medida(id),
        CONSTRAINT FK_almacen_trf_det_mov_salida
            FOREIGN KEY (movimiento_salida_id) REFERENCES dbo.almacen_movimientos(id),
        CONSTRAINT FK_almacen_trf_det_mov_entrada
            FOREIGN KEY (movimiento_entrada_id) REFERENCES dbo.almacen_movimientos(id),
        CONSTRAINT FK_almacen_trf_det_mov_rev_origen
            FOREIGN KEY (movimiento_reversion_origen_id) REFERENCES dbo.almacen_movimientos(id),
        CONSTRAINT FK_almacen_trf_det_mov_rev_destino
            FOREIGN KEY (movimiento_reversion_destino_id) REFERENCES dbo.almacen_movimientos(id)
    );

    CREATE INDEX IX_almacen_trf_det_trf ON dbo.almacen_transferencia_detalles (transferencia_id);
    CREATE INDEX IX_almacen_trf_det_prod ON dbo.almacen_transferencia_detalles (producto_id, transferencia_id);
END
GO

-- ==============================================================================
-- 5. COLUMNA local_id EN dbo.distintivo_entregas (CONTROL POR LOCAL)
-- ==============================================================================

IF COL_LENGTH('dbo.distintivo_entregas', 'local_id') IS NULL
BEGIN
    ALTER TABLE dbo.distintivo_entregas ADD local_id INT NULL;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'FK_distintivo_entregas_locales')
BEGIN
    ALTER TABLE dbo.distintivo_entregas
        ADD CONSTRAINT FK_distintivo_entregas_locales
            FOREIGN KEY (local_id) REFERENCES dbo.locales(id);
END
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = 'IX_distintivo_entregas_local_fecha'
      AND object_id = OBJECT_ID('dbo.distintivo_entregas')
)
BEGIN
    CREATE INDEX IX_distintivo_entregas_local_fecha
        ON dbo.distintivo_entregas (local_id, fecha_entrega DESC);
END
GO

-- ==============================================================================
-- 6. PROCEDIMIENTOS ALMACENADOS DE LOCALES Y ASIGNACIÓN DE ALMACÉN (1:1)
-- ==============================================================================

CREATE OR ALTER PROCEDURE dbo.sp_locales_listar
    @search       NVARCHAR(200) = NULL,
    @ubicacion    NVARCHAR(150) = NULL,
    @estado       VARCHAR(20)   = 'TODOS', -- TODOS | ACTIVO | INACTIVO
    @almacen_id   INT           = NULL,
    @sin_almacen  BIT           = NULL,    -- 1 = solo locales sin almacén asignado
    @page         INT           = 1,
    @limit        INT           = 10
AS
BEGIN
    SET NOCOUNT ON;

    IF @page IS NULL OR @page < 1 SET @page = 1;
    IF @limit IS NULL OR @limit < 1 SET @limit = 10;
    IF @limit > 100 SET @limit = 100;

    SET @search = NULLIF(LTRIM(RTRIM(ISNULL(@search, ''))), '');
    SET @ubicacion = NULLIF(LTRIM(RTRIM(ISNULL(@ubicacion, ''))), '');
    SET @estado = UPPER(LTRIM(RTRIM(ISNULL(@estado, 'TODOS'))));
    DECLARE @offset INT = (@page - 1) * @limit;

    SELECT
        l.id,
        l.codigo,
        l.nombre,
        l.alcance,
        l.responsable,
        l.telefono,
        l.almacen_id,
        a.codigo AS almacen_codigo,
        a.nombre AS almacen_nombre,
        a.activo AS almacen_activo,
        l.activo,
        l.created_at,
        l.updated_at,
        CAST(l.actualizado_por AS NVARCHAR(36)) AS actualizado_por,
        ue.nombre_completo AS actualizado_por_nombre,
        ISNULL(
            dbo.fn_config_formatear_direccion(dp.calle, dp.numero, dp.interior, dp.distrito, dp.provincia, dp.pais, dp.codigo_postal),
            ISNULL(l.direccion, N'-')
        ) AS direccion_principal,
        dp.distrito AS distrito_principal,
        dp.provincia AS provincia_principal,
        dp.pais AS pais_principal,
        (SELECT COUNT(1) FROM dbo.local_direcciones d2 WHERE d2.local_id = l.id AND d2.activo = 1) AS total_direcciones,
        COUNT(1) OVER() AS total_registros
    FROM dbo.locales l
    LEFT JOIN dbo.almacen_ubicaciones a ON a.id = l.almacen_id
    LEFT JOIN dbo.local_direcciones dp ON dp.local_id = l.id AND dp.es_principal = 1 AND dp.activo = 1
    LEFT JOIN dbo.usuarios ue ON ue.id = l.actualizado_por
    WHERE (@almacen_id IS NULL OR l.almacen_id = @almacen_id)
      AND (@sin_almacen IS NULL OR (@sin_almacen = 1 AND l.almacen_id IS NULL) OR (@sin_almacen = 0 AND l.almacen_id IS NOT NULL))
      AND (
            @estado = 'TODOS'
            OR (@estado = 'ACTIVO' AND l.activo = 1)
            OR (@estado = 'INACTIVO' AND l.activo = 0)
          )
      AND (
            @ubicacion IS NULL
            OR EXISTS (
                SELECT 1 FROM dbo.local_direcciones du
                WHERE du.local_id = l.id AND du.activo = 1
                  AND (
                      du.distrito LIKE '%' + @ubicacion + '%'
                      OR du.provincia LIKE '%' + @ubicacion + '%'
                      OR du.pais LIKE '%' + @ubicacion + '%'
                  )
            )
          )
      AND (
            @search IS NULL
            OR l.codigo LIKE '%' + @search + '%'
            OR l.nombre LIKE '%' + @search + '%'
            OR ISNULL(l.direccion, '') LIKE '%' + @search + '%'
            OR ISNULL(a.nombre, '') LIKE '%' + @search + '%'
            OR EXISTS (
                SELECT 1 FROM dbo.local_direcciones ds
                WHERE ds.local_id = l.id AND ds.activo = 1
                  AND (
                      ds.calle LIKE '%' + @search + '%'
                      OR ds.distrito LIKE '%' + @search + '%'
                      OR ds.provincia LIKE '%' + @search + '%'
                      OR ISNULL(ds.referencia, '') LIKE '%' + @search + '%'
                  )
            )
          )
    ORDER BY l.activo DESC, l.nombre ASC, l.id ASC
    OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_locales_obtener_detalle
    @local_id INT
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
        l.id,
        l.codigo,
        l.nombre,
        l.alcance,
        l.responsable,
        l.telefono,
        l.direccion AS direccion_resumen,
        l.almacen_id,
        a.codigo AS almacen_codigo,
        a.nombre AS almacen_nombre,
        a.activo AS almacen_activo,
        l.activo,
        l.created_at,
        l.updated_at,
        CAST(l.actualizado_por AS NVARCHAR(36)) AS actualizado_por,
        ue.nombre_completo AS actualizado_por_nombre,
        ISNULL((
            SELECT
                d.id, d.etiqueta, d.es_principal AS esPrincipal,
                d.calle, d.numero, d.interior, d.referencia,
                d.distrito, d.provincia, d.pais, d.codigo_postal AS codigoPostal, d.activo
            FROM dbo.local_direcciones d
            WHERE d.local_id = l.id AND d.activo = 1
            ORDER BY d.es_principal DESC, d.id ASC
            FOR JSON PATH
        ), '[]') AS direcciones_json,
        ISNULL((
            SELECT TOP 50
                h.id, h.accion,
                CAST(h.usuario_id AS NVARCHAR(36)) AS usuarioId,
                uh.nombre_completo AS usuarioNombre,
                h.valores_anteriores_json AS valoresAnterioresJson,
                h.valores_nuevos_json AS valoresNuevosJson,
                h.resumen_cambio AS resumenCambio,
                h.ip_address AS ipAddress,
                h.created_at AS createdAt
            FROM dbo.local_historial h
            LEFT JOIN dbo.usuarios uh ON uh.id = h.usuario_id
            WHERE h.local_id = l.id
            ORDER BY h.created_at DESC, h.id DESC
            FOR JSON PATH
        ), '[]') AS historial_json
    FROM dbo.locales l
    LEFT JOIN dbo.almacen_ubicaciones a ON a.id = l.almacen_id
    LEFT JOIN dbo.usuarios ue ON ue.id = l.actualizado_por
    WHERE l.id = @local_id;
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_locales_crear
    @codigo           VARCHAR(20),
    @nombre           NVARCHAR(150),
    @alcance          VARCHAR(30)   = 'SEDE_CUSCO',
    @responsable      NVARCHAR(150) = NULL,
    @telefono         VARCHAR(40)   = NULL,
    @almacen_id       INT           = NULL,
    @direcciones_json NVARCHAR(MAX),
    @usuario_id       NVARCHAR(36)  = NULL,
    @ip_address       VARCHAR(45)   = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    SET @codigo = UPPER(LTRIM(RTRIM(ISNULL(@codigo, ''))));
    SET @nombre = LTRIM(RTRIM(ISNULL(@nombre, '')));
    SET @alcance = UPPER(LTRIM(RTRIM(ISNULL(@alcance, 'SEDE_CUSCO'))));
    SET @responsable = NULLIF(LTRIM(RTRIM(ISNULL(@responsable, ''))), '');
    SET @telefono = NULLIF(LTRIM(RTRIM(ISNULL(@telefono, ''))), '');

    IF LEN(@codigo) < 3 OR @codigo LIKE '%[^A-Z0-9_-]%'
        THROW 51151, N'El código del local es obligatorio (mínimo 3 caracteres alfanuméricos, guiones o guion bajo).', 1;

    IF LEN(@nombre) < 3
        THROW 51152, N'El nombre del local es obligatorio y debe tener al menos 3 caracteres.', 1;

    IF EXISTS (SELECT 1 FROM dbo.locales WHERE codigo = @codigo)
        THROW 51153, N'Ya existe un local registrado con el mismo código.', 1;

    IF EXISTS (SELECT 1 FROM dbo.locales WHERE activo = 1 AND LOWER(LTRIM(RTRIM(nombre))) = LOWER(@nombre))
        THROW 51154, N'Ya existe otro local activo con el mismo nombre.', 1;

    IF @almacen_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM dbo.almacen_ubicaciones WHERE id = @almacen_id AND tipo = 'ALMACEN' AND activo = 1
    )
        THROW 51155, N'El almacén seleccionado para asignar no existe o se encuentra inactivo.', 1;

    IF @direcciones_json IS NULL OR ISJSON(@direcciones_json) <> 1
        THROW 51156, N'Debe enviar al menos una dirección principal con formato JSON válido.', 1;

    DECLARE @dirs TABLE (
        etiqueta NVARCHAR(80) NOT NULL, es_principal BIT NOT NULL,
        calle NVARCHAR(200) NOT NULL, numero VARCHAR(30) NOT NULL,
        interior VARCHAR(50) NULL, referencia NVARCHAR(300) NULL,
        distrito NVARCHAR(100) NOT NULL, provincia NVARCHAR(100) NOT NULL,
        pais NVARCHAR(80) NOT NULL, codigo_postal VARCHAR(20) NULL
    );

    INSERT INTO @dirs
    SELECT
        ISNULL(NULLIF(LTRIM(RTRIM(j.etiqueta)), ''), CASE WHEN ISNULL(j.esPrincipal, 0) = 1 THEN N'Dirección Principal' ELSE N'Dirección Secundaria' END),
        ISNULL(j.esPrincipal, 0),
        LTRIM(RTRIM(ISNULL(j.calle, ''))), LTRIM(RTRIM(ISNULL(j.numero, ''))),
        NULLIF(LTRIM(RTRIM(ISNULL(j.interior, ''))), ''), NULLIF(LTRIM(RTRIM(ISNULL(j.referencia, ''))), ''),
        LTRIM(RTRIM(ISNULL(j.distrito, ''))), LTRIM(RTRIM(ISNULL(j.provincia, ''))),
        LTRIM(RTRIM(ISNULL(j.pais, ''))), NULLIF(LTRIM(RTRIM(ISNULL(j.codigoPostal, ''))), '')
    FROM OPENJSON(@direcciones_json)
    WITH (
        etiqueta NVARCHAR(80) '$.etiqueta', esPrincipal BIT '$.esPrincipal',
        calle NVARCHAR(200) '$.calle', numero VARCHAR(30) '$.numero',
        interior VARCHAR(50) '$.interior', referencia NVARCHAR(300) '$.referencia',
        distrito NVARCHAR(100) '$.distrito', provincia NVARCHAR(100) '$.provincia',
        pais NVARCHAR(80) '$.pais', codigoPostal VARCHAR(20) '$.codigoPostal'
    ) j;

    IF (SELECT COUNT(1) FROM @dirs WHERE es_principal = 1) <> 1
        THROW 51157, N'Debe marcar exactamente una dirección como Principal.', 1;

    IF EXISTS (SELECT 1 FROM @dirs WHERE LEN(calle) < 2 OR LEN(numero) < 1 OR LEN(distrito) < 2 OR LEN(provincia) < 2 OR LEN(pais) < 2)
        THROW 51158, N'Toda dirección debe completar calle/avenida, número, distrito/ciudad, provincia/estado y país.', 1;

    DECLARE @dir_resumen NVARCHAR(300);
    SELECT TOP 1 @dir_resumen = dbo.fn_config_formatear_direccion(calle, numero, interior, distrito, provincia, pais, codigo_postal)
    FROM @dirs WHERE es_principal = 1;

    DECLARE @usuario_uid UNIQUEIDENTIFIER = TRY_CONVERT(UNIQUEIDENTIFIER, @usuario_id);
    IF @usuario_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE id = @usuario_uid)
        SET @usuario_uid = NULL;

    DECLARE @nuevo_id INT;

    BEGIN TRANSACTION;
    BEGIN TRY
        INSERT INTO dbo.locales (codigo, nombre, alcance, direccion, responsable, telefono, almacen_id, activo, actualizado_por)
        VALUES (@codigo, @nombre, @alcance, @dir_resumen, @responsable, @telefono, @almacen_id, 1, @usuario_uid);

        SET @nuevo_id = SCOPE_IDENTITY();

        INSERT INTO dbo.local_direcciones (
            local_id, etiqueta, es_principal, calle, numero, interior,
            referencia, distrito, provincia, pais, codigo_postal, activo
        )
        SELECT
            @nuevo_id, etiqueta, es_principal, calle, numero, interior,
            referencia, distrito, provincia, pais, codigo_postal, 1
        FROM @dirs;

        DECLARE @new_json NVARCHAR(MAX) = (
            SELECT l.codigo, l.nombre, l.alcance, l.responsable, l.telefono, l.almacen_id AS almacenId, l.activo, l.direccion AS direccionPrincipal
            FROM dbo.locales l WHERE l.id = @nuevo_id
            FOR JSON PATH, WITHOUT_ARRAY_WRAPPER
        );

        INSERT INTO dbo.local_historial (local_id, accion, usuario_id, valores_anteriores_json, valores_nuevos_json, resumen_cambio, ip_address)
        VALUES (@nuevo_id, 'CREATE', @usuario_uid, NULL, @new_json, N'Registro inicial de local "' + @nombre + N'".', @ip_address);

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH

    EXEC dbo.sp_locales_obtener_detalle @local_id = @nuevo_id;
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_locales_actualizar
    @local_id         INT,
    @nombre           NVARCHAR(150),
    @alcance          VARCHAR(30)   = 'SEDE_CUSCO',
    @responsable      NVARCHAR(150) = NULL,
    @telefono         VARCHAR(40)   = NULL,
    @activo           BIT           = 1,
    @direcciones_json NVARCHAR(MAX),
    @usuario_id       NVARCHAR(36)  = NULL,
    @ip_address       VARCHAR(45)   = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    IF NOT EXISTS (SELECT 1 FROM dbo.locales WHERE id = @local_id)
        THROW 51150, N'El local solicitado no existe.', 1;

    SET @nombre = LTRIM(RTRIM(ISNULL(@nombre, '')));
    SET @alcance = UPPER(LTRIM(RTRIM(ISNULL(@alcance, 'SEDE_CUSCO'))));
    SET @responsable = NULLIF(LTRIM(RTRIM(ISNULL(@responsable, ''))), '');
    SET @telefono = NULLIF(LTRIM(RTRIM(ISNULL(@telefono, ''))), '');

    IF LEN(@nombre) < 3
        THROW 51152, N'El nombre del local es obligatorio y debe tener al menos 3 caracteres.', 1;

    IF EXISTS (
        SELECT 1 FROM dbo.locales
        WHERE id <> @local_id AND activo = 1 AND LOWER(LTRIM(RTRIM(nombre))) = LOWER(@nombre)
    )
        THROW 51154, N'Ya existe otro local activo con el mismo nombre.', 1;

    IF @direcciones_json IS NULL OR ISJSON(@direcciones_json) <> 1
        THROW 51156, N'Debe enviar al menos una dirección principal con formato JSON válido.', 1;

    DECLARE @dirs TABLE (
        id INT NULL, etiqueta NVARCHAR(80) NOT NULL, es_principal BIT NOT NULL,
        calle NVARCHAR(200) NOT NULL, numero VARCHAR(30) NOT NULL,
        interior VARCHAR(50) NULL, referencia NVARCHAR(300) NULL,
        distrito NVARCHAR(100) NOT NULL, provincia NVARCHAR(100) NOT NULL,
        pais NVARCHAR(80) NOT NULL, codigo_postal VARCHAR(20) NULL
    );

    INSERT INTO @dirs
    SELECT
        j.id,
        ISNULL(NULLIF(LTRIM(RTRIM(j.etiqueta)), ''), CASE WHEN ISNULL(j.esPrincipal, 0) = 1 THEN N'Dirección Principal' ELSE N'Dirección Secundaria' END),
        ISNULL(j.esPrincipal, 0),
        LTRIM(RTRIM(ISNULL(j.calle, ''))), LTRIM(RTRIM(ISNULL(j.numero, ''))),
        NULLIF(LTRIM(RTRIM(ISNULL(j.interior, ''))), ''), NULLIF(LTRIM(RTRIM(ISNULL(j.referencia, ''))), ''),
        LTRIM(RTRIM(ISNULL(j.distrito, ''))), LTRIM(RTRIM(ISNULL(j.provincia, ''))),
        LTRIM(RTRIM(ISNULL(j.pais, ''))), NULLIF(LTRIM(RTRIM(ISNULL(j.codigoPostal, ''))), '')
    FROM OPENJSON(@direcciones_json)
    WITH (
        id INT '$.id', etiqueta NVARCHAR(80) '$.etiqueta', esPrincipal BIT '$.esPrincipal',
        calle NVARCHAR(200) '$.calle', numero VARCHAR(30) '$.numero',
        interior VARCHAR(50) '$.interior', referencia NVARCHAR(300) '$.referencia',
        distrito NVARCHAR(100) '$.distrito', provincia NVARCHAR(100) '$.provincia',
        pais NVARCHAR(80) '$.pais', codigoPostal VARCHAR(20) '$.codigoPostal'
    ) j;

    IF (SELECT COUNT(1) FROM @dirs WHERE es_principal = 1) <> 1
        THROW 51157, N'Debe marcar exactamente una dirección como Principal.', 1;

    IF EXISTS (SELECT 1 FROM @dirs WHERE LEN(calle) < 2 OR LEN(numero) < 1 OR LEN(distrito) < 2 OR LEN(provincia) < 2 OR LEN(pais) < 2)
        THROW 51158, N'Toda dirección debe completar calle/avenida, número, distrito/ciudad, provincia/estado y país.', 1;

    DECLARE @nueva_dir_resumen NVARCHAR(300);
    SELECT TOP 1 @nueva_dir_resumen = dbo.fn_config_formatear_direccion(calle, numero, interior, distrito, provincia, pais, codigo_postal)
    FROM @dirs WHERE es_principal = 1;

    DECLARE @old_nombre NVARCHAR(150), @old_activo BIT, @old_json NVARCHAR(MAX);
    SELECT @old_nombre = nombre, @old_activo = activo FROM dbo.locales WHERE id = @local_id;
    SET @old_json = (
        SELECT l.nombre, l.alcance, l.responsable, l.telefono, l.activo, l.direccion AS direccionPrincipal
        FROM dbo.locales l WHERE l.id = @local_id
        FOR JSON PATH, WITHOUT_ARRAY_WRAPPER
    );

    DECLARE @usuario_uid UNIQUEIDENTIFIER = TRY_CONVERT(UNIQUEIDENTIFIER, @usuario_id);
    IF @usuario_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE id = @usuario_uid)
        SET @usuario_uid = NULL;

    BEGIN TRANSACTION;
    BEGIN TRY
        UPDATE dbo.locales
        SET nombre = @nombre,
            alcance = @alcance,
            responsable = @responsable,
            telefono = @telefono,
            direccion = @nueva_dir_resumen,
            activo = ISNULL(@activo, 1),
            actualizado_por = @usuario_uid,
            updated_at = GETDATE()
        WHERE id = @local_id;

        UPDATE dbo.local_direcciones
        SET activo = 0, es_principal = 0, updated_at = GETDATE()
        WHERE local_id = @local_id;

        UPDATE d
        SET d.etiqueta = src.etiqueta, d.es_principal = src.es_principal,
            d.calle = src.calle, d.numero = src.numero, d.interior = src.interior,
            d.referencia = src.referencia, d.distrito = src.distrito,
            d.provincia = src.provincia, d.pais = src.pais,
            d.codigo_postal = src.codigo_postal, d.activo = 1, d.updated_at = GETDATE()
        FROM dbo.local_direcciones d
        INNER JOIN @dirs src ON src.id = d.id
        WHERE d.local_id = @local_id;

        INSERT INTO dbo.local_direcciones (
            local_id, etiqueta, es_principal, calle, numero, interior,
            referencia, distrito, provincia, pais, codigo_postal, activo
        )
        SELECT
            @local_id, src.etiqueta, src.es_principal, src.calle, src.numero, src.interior,
            src.referencia, src.distrito, src.provincia, src.pais, src.codigo_postal, 1
        FROM @dirs src
        WHERE src.id IS NULL
           OR NOT EXISTS (SELECT 1 FROM dbo.local_direcciones d WHERE d.id = src.id AND d.local_id = @local_id);

        DECLARE @new_json NVARCHAR(MAX) = (
            SELECT l.nombre, l.alcance, l.responsable, l.telefono, l.activo, l.direccion AS direccionPrincipal
            FROM dbo.locales l WHERE l.id = @local_id
            FOR JSON PATH, WITHOUT_ARRAY_WRAPPER
        );

        DECLARE @resumen NVARCHAR(500) = N'';
        IF @old_nombre <> @nombre SET @resumen = @resumen + N'Nombre actualizado. ';
        IF @old_activo <> ISNULL(@activo, 1) SET @resumen = @resumen + N'Estado cambiado a ' + CASE WHEN ISNULL(@activo, 1) = 1 THEN N'ACTIVO' ELSE N'INACTIVO' END + N'. ';
        IF LEN(@resumen) = 0 SET @resumen = N'Actualización de datos y direcciones del local.';

        INSERT INTO dbo.local_historial (local_id, accion, usuario_id, valores_anteriores_json, valores_nuevos_json, resumen_cambio, ip_address)
        VALUES (@local_id, 'UPDATE', @usuario_uid, @old_json, @new_json, LTRIM(RTRIM(@resumen)), @ip_address);

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH

    EXEC dbo.sp_locales_obtener_detalle @local_id = @local_id;
END
GO

-- Asignar / reasignar / desasignar almacén único a un local (1 Local -> 1 Almacén)
CREATE OR ALTER PROCEDURE dbo.sp_locales_asignar_almacen
    @local_id    INT,
    @almacen_id  INT          = NULL, -- NULL = desasignar
    @usuario_id  NVARCHAR(36) = NULL,
    @ip_address  VARCHAR(45)  = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    IF NOT EXISTS (SELECT 1 FROM dbo.locales WHERE id = @local_id)
        THROW 51150, N'El local solicitado no existe.', 1;

    DECLARE @alm_nombre_nuevo NVARCHAR(150) = NULL;
    IF @almacen_id IS NOT NULL
    BEGIN
        SELECT @alm_nombre_nuevo = nombre
        FROM dbo.almacen_ubicaciones
        WHERE id = @almacen_id AND tipo = 'ALMACEN' AND activo = 1;

        IF @alm_nombre_nuevo IS NULL
            THROW 51155, N'El almacén seleccionado no existe o se encuentra inactivo.', 1;
    END

    DECLARE @old_alm_id INT, @old_alm_nombre NVARCHAR(150), @local_nombre NVARCHAR(150);
    SELECT
        @old_alm_id = l.almacen_id,
        @old_alm_nombre = a.nombre,
        @local_nombre = l.nombre
    FROM dbo.locales l
    LEFT JOIN dbo.almacen_ubicaciones a ON a.id = l.almacen_id
    WHERE l.id = @local_id;

    DECLARE @usuario_uid UNIQUEIDENTIFIER = TRY_CONVERT(UNIQUEIDENTIFIER, @usuario_id);
    IF @usuario_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE id = @usuario_uid)
        SET @usuario_uid = NULL;

    BEGIN TRANSACTION;
    BEGIN TRY
        UPDATE dbo.locales
        SET almacen_id = @almacen_id,
            actualizado_por = @usuario_uid,
            updated_at = GETDATE()
        WHERE id = @local_id;

        DECLARE @old_json NVARCHAR(MAX) = (
            SELECT @old_alm_id AS almacenId, @old_alm_nombre AS almacenNombre FOR JSON PATH, WITHOUT_ARRAY_WRAPPER
        );
        DECLARE @new_json NVARCHAR(MAX) = (
            SELECT @almacen_id AS almacenId, @alm_nombre_nuevo AS almacenNombre FOR JSON PATH, WITHOUT_ARRAY_WRAPPER
        );
        DECLARE @resumen NVARCHAR(500) = CASE
            WHEN @almacen_id IS NULL THEN N'Se desasignó el almacén "' + ISNULL(@old_alm_nombre, N'') + N'" del local.'
            WHEN @old_alm_id IS NULL THEN N'Se asignó el almacén "' + @alm_nombre_nuevo + N'" al local.'
            ELSE N'Almacén reasignado: "' + ISNULL(@old_alm_nombre, N'Ninguno') + N'" → "' + @alm_nombre_nuevo + N'".'
        END;

        INSERT INTO dbo.local_historial (local_id, accion, usuario_id, valores_anteriores_json, valores_nuevos_json, resumen_cambio, ip_address)
        VALUES (@local_id, 'ASIGNACION_ALMACEN', @usuario_uid, @old_json, @new_json, @resumen, @ip_address);

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH

    EXEC dbo.sp_locales_obtener_detalle @local_id = @local_id;
END
GO

-- ==============================================================================
-- 7. ACTUALIZAR SPs DE ALMACENES (SOLO tipo = 'ALMACEN' + locales asignados)
-- ==============================================================================

CREATE OR ALTER PROCEDURE dbo.sp_config_listar_almacenes
    @search    NVARCHAR(200) = NULL,
    @tipo      VARCHAR(20)   = 'ALMACEN',
    @estado    VARCHAR(20)   = 'TODOS',
    @ubicacion NVARCHAR(150) = NULL,
    @page      INT           = 1,
    @limit     INT           = 10
AS
BEGIN
    SET NOCOUNT ON;

    IF @page IS NULL OR @page < 1 SET @page = 1;
    IF @limit IS NULL OR @limit < 1 SET @limit = 10;
    IF @limit > 100 SET @limit = 100;

    SET @search = NULLIF(LTRIM(RTRIM(ISNULL(@search, ''))), '');
    SET @ubicacion = NULLIF(LTRIM(RTRIM(ISNULL(@ubicacion, ''))), '');
    SET @estado = UPPER(LTRIM(RTRIM(ISNULL(@estado, 'TODOS'))));
    DECLARE @offset INT = (@page - 1) * @limit;

    SELECT
        u.id,
        u.codigo,
        u.nombre,
        u.tipo,
        u.alcance,
        u.responsable,
        u.activo,
        u.created_at,
        u.updated_at,
        CAST(u.actualizado_por AS NVARCHAR(36)) AS actualizado_por,
        ue.nombre_completo AS actualizado_por_nombre,
        ISNULL(
            dbo.fn_config_formatear_direccion(dp.calle, dp.numero, dp.interior, dp.distrito, dp.provincia, dp.pais, dp.codigo_postal),
            ISNULL(u.direccion, N'-')
        ) AS direccion_principal,
        dp.distrito AS distrito_principal,
        dp.provincia AS provincia_principal,
        dp.pais AS pais_principal,
        (SELECT COUNT(1) FROM dbo.almacen_ubicacion_direcciones d2 WHERE d2.ubicacion_id = u.id AND d2.activo = 1) AS total_direcciones,
        ISNULL((
            SELECT l.id, l.codigo, l.nombre, l.activo
            FROM dbo.locales l
            WHERE l.almacen_id = u.id
            ORDER BY l.activo DESC, l.nombre ASC
            FOR JSON PATH
        ), '[]') AS locales_asignados_json,
        COUNT(1) OVER() AS total_registros
    FROM dbo.almacen_ubicaciones u
    LEFT JOIN dbo.almacen_ubicacion_direcciones dp
        ON dp.ubicacion_id = u.id AND dp.es_principal = 1 AND dp.activo = 1
    LEFT JOIN dbo.usuarios ue ON ue.id = u.actualizado_por
    WHERE u.tipo = 'ALMACEN'
      AND (
            @estado = 'TODOS'
            OR (@estado = 'ACTIVO' AND u.activo = 1)
            OR (@estado = 'INACTIVO' AND u.activo = 0)
          )
      AND (
            @ubicacion IS NULL
            OR EXISTS (
                SELECT 1 FROM dbo.almacen_ubicacion_direcciones du
                WHERE du.ubicacion_id = u.id AND du.activo = 1
                  AND (
                      du.distrito LIKE '%' + @ubicacion + '%'
                      OR du.provincia LIKE '%' + @ubicacion + '%'
                      OR du.pais LIKE '%' + @ubicacion + '%'
                  )
            )
          )
      AND (
            @search IS NULL
            OR u.codigo LIKE '%' + @search + '%'
            OR u.nombre LIKE '%' + @search + '%'
            OR ISNULL(u.direccion, '') LIKE '%' + @search + '%'
            OR EXISTS (
                SELECT 1 FROM dbo.almacen_ubicacion_direcciones ds
                WHERE ds.ubicacion_id = u.id AND ds.activo = 1
                  AND (
                      ds.calle LIKE '%' + @search + '%'
                      OR ds.distrito LIKE '%' + @search + '%'
                      OR ds.provincia LIKE '%' + @search + '%'
                      OR ISNULL(ds.referencia, '') LIKE '%' + @search + '%'
                  )
            )
          )
    ORDER BY u.activo DESC, u.updated_at DESC, u.id ASC
    OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_config_obtener_almacen_detalle
    @ubicacion_id INT
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
        u.id,
        u.codigo,
        u.nombre,
        u.tipo,
        u.alcance,
        u.responsable,
        u.direccion AS direccion_resumen,
        u.activo,
        u.created_at,
        u.updated_at,
        CAST(u.actualizado_por AS NVARCHAR(36)) AS actualizado_por,
        ue.nombre_completo AS actualizado_por_nombre,
        ISNULL((
            SELECT l.id, l.codigo, l.nombre, l.activo, l.direccion
            FROM dbo.locales l
            WHERE l.almacen_id = u.id
            ORDER BY l.activo DESC, l.nombre ASC
            FOR JSON PATH
        ), '[]') AS locales_asignados_json,
        ISNULL((
            SELECT
                d.id, d.etiqueta, d.es_principal AS esPrincipal,
                d.calle, d.numero, d.interior, d.referencia,
                d.distrito, d.provincia, d.pais, d.codigo_postal AS codigoPostal, d.activo
            FROM dbo.almacen_ubicacion_direcciones d
            WHERE d.ubicacion_id = u.id AND d.activo = 1
            ORDER BY d.es_principal DESC, d.id ASC
            FOR JSON PATH
        ), '[]') AS direcciones_json,
        ISNULL((
            SELECT TOP 50
                h.id, h.accion,
                CAST(h.usuario_id AS NVARCHAR(36)) AS usuarioId,
                uh.nombre_completo AS usuarioNombre,
                h.valores_anteriores_json AS valoresAnterioresJson,
                h.valores_nuevos_json AS valoresNuevosJson,
                h.resumen_cambio AS resumenCambio,
                h.ip_address AS ipAddress,
                h.created_at AS createdAt
            FROM dbo.almacen_ubicacion_historial h
            LEFT JOIN dbo.usuarios uh ON uh.id = h.usuario_id
            WHERE h.ubicacion_id = u.id
            ORDER BY h.created_at DESC, h.id DESC
            FOR JSON PATH
        ), '[]') AS historial_json
    FROM dbo.almacen_ubicaciones u
    LEFT JOIN dbo.usuarios ue ON ue.id = u.actualizado_por
    WHERE u.id = @ubicacion_id;
END
GO

-- Garantizar que catálogos de Mermas, Ingresos y Consulta de Stock solo devuelvan ALMACENES (tipo = 'ALMACEN')
CREATE OR ALTER PROCEDURE dbo.sp_almacen_listar_catalogos_mermas
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
        ISNULL((
            SELECT id, codigo, nombre, direccion, responsable
            FROM dbo.almacen_ubicaciones
            WHERE activo = 1 AND tipo = 'ALMACEN'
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

CREATE OR ALTER PROCEDURE dbo.sp_almacen_listar_catalogos_ingresos
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
        ISNULL((
            SELECT id, codigo, nombre, tipo, direccion, responsable
            FROM dbo.almacen_ubicaciones
            WHERE activo = 1 AND tipo = 'ALMACEN'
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
            SELECT CAST(id AS NVARCHAR(36)) AS id, username, nombre_completo AS nombreCompleto, rol
            FROM dbo.usuarios
            WHERE activo = 1
            ORDER BY nombre_completo ASC
            FOR JSON PATH
        ), '[]') AS usuarios_json;
END
GO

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
      AND p.usa_stock = 1
      AND u.activo = 1
      AND u.tipo = 'ALMACEN'
      AND (@almacen_id IS NULL OR u.id = @almacen_id)
      AND (@producto_id IS NULL OR p.id = @producto_id)
    ORDER BY u.id ASC, p.nombre ASC;
END
GO

-- ==============================================================================
-- 8. SP KARDEX INTEGRAL PAGINADO CON FILTROS Y TOTALES
-- ==============================================================================

CREATE OR ALTER PROCEDURE dbo.sp_almacen_listar_kardex
    @almacen_id      INT           = NULL,
    @local_id        INT           = NULL,
    @producto_id     INT           = NULL,
    @tipo_movimiento VARCHAR(30)   = NULL,
    @referencia_tipo VARCHAR(30)   = NULL,
    @fecha_desde     DATE          = NULL,
    @fecha_hasta     DATE          = NULL,
    @search          NVARCHAR(200) = NULL,
    @page            INT           = 1,
    @limit           INT           = 25
AS
BEGIN
    SET NOCOUNT ON;

    IF @page IS NULL OR @page < 1 SET @page = 1;
    IF @limit IS NULL OR @limit < 1 SET @limit = 25;
    IF @limit > 5000 SET @limit = 5000;

    SET @tipo_movimiento = NULLIF(UPPER(LTRIM(RTRIM(ISNULL(@tipo_movimiento, '')))), '');
    SET @referencia_tipo = NULLIF(UPPER(LTRIM(RTRIM(ISNULL(@referencia_tipo, '')))), '');
    SET @search = NULLIF(LTRIM(RTRIM(ISNULL(@search, ''))), '');

    -- Si se filtra por local_id, resolver su almacén asignado
    DECLARE @almacen_desde_local INT = NULL;
    IF @local_id IS NOT NULL
    BEGIN
        SELECT @almacen_desde_local = almacen_id FROM dbo.locales WHERE id = @local_id;
        -- Si el local no tiene almacén asignado, forzar 0 resultados
        IF @almacen_desde_local IS NULL SET @almacen_desde_local = -1;
    END

    DECLARE @offset INT = (@page - 1) * @limit;

    ;WITH Base AS (
        SELECT
            m.id,
            m.almacen_id,
            a.codigo AS almacen_codigo,
            a.nombre AS almacen_nombre,
            m.producto_id,
            p.codigo AS producto_codigo,
            p.nombre AS producto_nombre,
            m.tipo_movimiento,
            m.referencia_tipo,
            m.referencia_id,
            CASE m.referencia_tipo
                WHEN 'INGRESO_ALMACEN' THEN ing.codigo
                WHEN 'MERMA'           THEN mrm.codigo
                WHEN 'TRANSFERENCIA'   THEN trf.codigo
                WHEN 'DISTINTIVO'      THEN dst.codigo
                ELSE NULL
            END AS referencia_codigo,
            m.unidad_medida_id,
            um.codigo_sunat AS unidad_codigo,
            um.abreviatura AS unidad_abreviatura,
            ub.abreviatura AS unidad_base_abreviatura,
            m.cantidad_movimiento,
            m.factor_conversion,
            m.cantidad_base,
            m.variacion_stock,
            m.stock_anterior,
            m.stock_posterior,
            m.observacion,
            CAST(m.usuario_id AS NVARCHAR(36)) AS usuario_id,
            u.nombre_completo AS usuario_nombre,
            m.created_at
        FROM dbo.almacen_movimientos m
        INNER JOIN dbo.almacen_ubicaciones a ON a.id = m.almacen_id
        INNER JOIN dbo.almacen_productos p ON p.id = m.producto_id
        INNER JOIN dbo.sunat_unidades_medida um ON um.id = m.unidad_medida_id
        INNER JOIN dbo.sunat_unidades_medida ub ON ub.id = p.unidad_base_id
        LEFT JOIN dbo.usuarios u ON u.id = m.usuario_id
        LEFT JOIN dbo.almacen_ingresos ing ON m.referencia_tipo = 'INGRESO_ALMACEN' AND ing.id = m.referencia_id
        LEFT JOIN dbo.almacen_mermas mrm ON m.referencia_tipo = 'MERMA' AND mrm.id = m.referencia_id
        LEFT JOIN dbo.almacen_transferencias trf ON m.referencia_tipo = 'TRANSFERENCIA' AND trf.id = m.referencia_id
        LEFT JOIN dbo.distintivo_entregas dst ON m.referencia_tipo = 'DISTINTIVO' AND dst.id = m.referencia_id
        WHERE (@almacen_id IS NULL OR m.almacen_id = @almacen_id)
          AND (@almacen_desde_local IS NULL OR m.almacen_id = @almacen_desde_local)
          AND (@producto_id IS NULL OR m.producto_id = @producto_id)
          AND (@tipo_movimiento IS NULL OR m.tipo_movimiento = @tipo_movimiento)
          AND (@referencia_tipo IS NULL OR m.referencia_tipo = @referencia_tipo)
          AND (@fecha_desde IS NULL OR CAST(m.created_at AS DATE) >= @fecha_desde)
          AND (@fecha_hasta IS NULL OR CAST(m.created_at AS DATE) <= @fecha_hasta)
          AND (
                @search IS NULL
                OR p.codigo LIKE '%' + @search + '%'
                OR p.nombre LIKE '%' + @search + '%'
                OR a.nombre LIKE '%' + @search + '%'
                OR ISNULL(m.observacion, '') LIKE '%' + @search + '%'
                OR ISNULL(ing.codigo, '') LIKE '%' + @search + '%'
                OR ISNULL(mrm.codigo, '') LIKE '%' + @search + '%'
                OR ISNULL(trf.codigo, '') LIKE '%' + @search + '%'
                OR ISNULL(dst.codigo, '') LIKE '%' + @search + '%'
              )
    )
    SELECT
        b.*,
        COUNT(1) OVER() AS total_registros,
        SUM(CASE WHEN b.variacion_stock > 0 THEN b.variacion_stock ELSE 0 END) OVER() AS total_entradas_base,
        SUM(CASE WHEN b.variacion_stock < 0 THEN ABS(b.variacion_stock) ELSE 0 END) OVER() AS total_salidas_base,
        SUM(b.variacion_stock) OVER() AS variacion_neta_base
    FROM Base b
    ORDER BY b.created_at DESC, b.id DESC
    OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;
END
GO

-- ==============================================================================
-- 9. PROCEDIMIENTOS ALMACENADOS DE TRANSFERENCIAS ENTRE ALMACENES
-- ==============================================================================

CREATE OR ALTER PROCEDURE dbo.sp_almacen_listar_catalogos_transferencias
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
        ISNULL((
            SELECT id, codigo, nombre, direccion, responsable
            FROM dbo.almacen_ubicaciones
            WHERE activo = 1 AND tipo = 'ALMACEN'
            ORDER BY id ASC
            FOR JSON PATH
        ), '[]') AS almacenes_json,
        ISNULL((
            SELECT
                l.id, l.codigo, l.nombre, l.almacen_id AS almacenId,
                a.codigo AS almacenCodigo, a.nombre AS almacenNombre
            FROM dbo.locales l
            LEFT JOIN dbo.almacen_ubicaciones a ON a.id = l.almacen_id AND a.activo = 1
            WHERE l.activo = 1
            ORDER BY l.nombre ASC
            FOR JSON PATH
        ), '[]') AS locales_json,
        ISNULL((
            SELECT id, codigo, nombre, descripcion, requiere_local_destino AS requiereLocalDestino
            FROM dbo.almacen_motivos_transferencia
            WHERE activo = 1
            ORDER BY id ASC
            FOR JSON PATH
        ), '[]') AS motivos_json;
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_almacen_obtener_transferencia_detalle
    @transferencia_id INT
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
        t.id,
        t.codigo,
        t.almacen_origen_id,
        ao.codigo AS almacen_origen_codigo,
        ao.nombre AS almacen_origen_nombre,
        t.almacen_destino_id,
        ad.codigo AS almacen_destino_codigo,
        ad.nombre AS almacen_destino_nombre,
        t.motivo_transferencia_id,
        mt.codigo AS motivo_codigo,
        mt.nombre AS motivo_nombre,
        mt.requiere_local_destino AS motivo_requiere_local,
        t.local_destino_id,
        ld.codigo AS local_destino_codigo,
        ld.nombre AS local_destino_nombre,
        t.fecha_transferencia,
        t.referencia_documento,
        t.observacion,
        t.estado,
        t.motivo_anulacion,
        CAST(t.creado_por AS NVARCHAR(36)) AS creado_por,
        uc.nombre_completo AS creado_por_nombre,
        CAST(t.despachado_por AS NVARCHAR(36)) AS despachado_por,
        ud.nombre_completo AS despachado_por_nombre,
        t.despachado_at,
        CAST(t.recibido_por AS NVARCHAR(36)) AS recibido_por,
        ur.nombre_completo AS recibido_por_nombre,
        t.recibido_at,
        CAST(t.anulado_por AS NVARCHAR(36)) AS anulado_por,
        ua.nombre_completo AS anulado_por_nombre,
        t.anulado_at,
        t.created_at,
        t.updated_at,
        ISNULL((
            SELECT
                d.id,
                d.producto_id AS productoId,
                p.codigo AS productoCodigo,
                p.nombre AS productoNombre,
                p.activo AS productoActivo,
                d.unidad_medida_id AS unidadMedidaId,
                um.codigo_sunat AS unidadCodigo,
                um.nombre AS unidadNombre,
                um.abreviatura AS unidadAbreviatura,
                ub.abreviatura AS unidadBaseAbreviatura,
                d.cantidad,
                d.factor_conversion AS factorConversion,
                d.cantidad_base AS cantidadBase,
                d.observacion,
                d.movimiento_salida_id AS movimientoSalidaId,
                d.movimiento_entrada_id AS movimientoEntradaId,
                d.movimiento_reversion_origen_id AS movimientoReversionOrigenId,
                d.movimiento_reversion_destino_id AS movimientoReversionDestinoId,
                ISNULL(so.stock_actual, 0) AS stockActualOrigen,
                ISNULL(sd.stock_actual, 0) AS stockActualDestino
            FROM dbo.almacen_transferencia_detalles d
            INNER JOIN dbo.almacen_productos p ON p.id = d.producto_id
            INNER JOIN dbo.sunat_unidades_medida um ON um.id = d.unidad_medida_id
            INNER JOIN dbo.sunat_unidades_medida ub ON ub.id = p.unidad_base_id
            LEFT JOIN dbo.almacen_stock so ON so.almacen_id = t.almacen_origen_id AND so.producto_id = d.producto_id
            LEFT JOIN dbo.almacen_stock sd ON sd.almacen_id = t.almacen_destino_id AND sd.producto_id = d.producto_id
            WHERE d.transferencia_id = t.id
            ORDER BY d.id ASC
            FOR JSON PATH
        ), '[]') AS detalles_json,
        ISNULL((
            SELECT
                m.id,
                m.almacen_id AS almacenId,
                al.nombre AS almacenNombre,
                m.producto_id AS productoId,
                p.codigo AS productoCodigo,
                p.nombre AS productoNombre,
                m.tipo_movimiento AS tipoMovimiento,
                m.cantidad_movimiento AS cantidadMovimiento,
                um.abreviatura AS unidadAbreviatura,
                ub.abreviatura AS unidadBaseAbreviatura,
                m.factor_conversion AS factorConversion,
                m.cantidad_base AS cantidadBase,
                m.variacion_stock AS variacionStock,
                m.stock_anterior AS stockAnterior,
                m.stock_posterior AS stockPosterior,
                m.observacion,
                u.nombre_completo AS usuarioNombre,
                m.created_at AS createdAt
            FROM dbo.almacen_movimientos m
            INNER JOIN dbo.almacen_ubicaciones al ON al.id = m.almacen_id
            INNER JOIN dbo.almacen_productos p ON p.id = m.producto_id
            INNER JOIN dbo.sunat_unidades_medida um ON um.id = m.unidad_medida_id
            INNER JOIN dbo.sunat_unidades_medida ub ON ub.id = p.unidad_base_id
            LEFT JOIN dbo.usuarios u ON u.id = m.usuario_id
            WHERE m.referencia_tipo = 'TRANSFERENCIA' AND m.referencia_id = t.id
            ORDER BY m.created_at ASC, m.id ASC
            FOR JSON PATH
        ), '[]') AS movimientos_json
    FROM dbo.almacen_transferencias t
    INNER JOIN dbo.almacen_ubicaciones ao ON ao.id = t.almacen_origen_id
    INNER JOIN dbo.almacen_ubicaciones ad ON ad.id = t.almacen_destino_id
    INNER JOIN dbo.almacen_motivos_transferencia mt ON mt.id = t.motivo_transferencia_id
    LEFT JOIN dbo.locales ld ON ld.id = t.local_destino_id
    LEFT JOIN dbo.usuarios uc ON uc.id = t.creado_por
    LEFT JOIN dbo.usuarios ud ON ud.id = t.despachado_por
    LEFT JOIN dbo.usuarios ur ON ur.id = t.recibido_por
    LEFT JOIN dbo.usuarios ua ON ua.id = t.anulado_por
    WHERE t.id = @transferencia_id;
END
GO

-- Despachar Transferencia (BORRADOR -> EN_TRANSITO: bloquea y descuenta stock origen + Kardex TRANSFERENCIA_SALIDA)
CREATE OR ALTER PROCEDURE dbo.sp_almacen_despachar_transferencia
    @transferencia_id INT,
    @usuario_id       NVARCHAR(36) = NULL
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
        DECLARE @origen_id INT, @destino_id INT, @estado VARCHAR(20), @codigo VARCHAR(30),
                @motivo_nombre NVARCHAR(120), @destino_nombre NVARCHAR(150);

        SELECT
            @origen_id = t.almacen_origen_id,
            @destino_id = t.almacen_destino_id,
            @estado = t.estado,
            @codigo = t.codigo,
            @motivo_nombre = mt.nombre,
            @destino_nombre = ad.nombre
        FROM dbo.almacen_transferencias t WITH (UPDLOCK, HOLDLOCK)
        INNER JOIN dbo.almacen_motivos_transferencia mt ON mt.id = t.motivo_transferencia_id
        INNER JOIN dbo.almacen_ubicaciones ad ON ad.id = t.almacen_destino_id
        WHERE t.id = @transferencia_id;

        IF @estado IS NULL
            THROW 51210, N'La transferencia solicitada no existe.', 1;

        IF @estado <> 'BORRADOR'
        BEGIN
            DECLARE @msg_e NVARCHAR(300) = N'Solo se pueden despachar transferencias en estado BORRADOR (estado actual: ' + @estado + N').';
            THROW 51211, @msg_e, 1;
        END

        IF NOT EXISTS (SELECT 1 FROM dbo.almacen_ubicaciones WHERE id = @origen_id AND tipo = 'ALMACEN' AND activo = 1)
            THROW 51200, N'El almacén origen no se encuentra activo.', 1;

        IF NOT EXISTS (SELECT 1 FROM dbo.almacen_ubicaciones WHERE id = @destino_id AND tipo = 'ALMACEN' AND activo = 1)
            THROW 51201, N'El almacén destino no se encuentra activo.', 1;

        DECLARE @usuario_uid UNIQUEIDENTIFIER = TRY_CONVERT(UNIQUEIDENTIFIER, @usuario_id);
        IF @usuario_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE id = @usuario_uid)
            SET @usuario_uid = NULL;

        DECLARE @det_id INT, @prod_id INT, @um_id INT, @cant DECIMAL(14,4),
                @factor DECIMAL(14,4), @cant_base DECIMAL(14,4), @det_obs NVARCHAR(500),
                @prod_activo BIT, @prod_usa_stock BIT, @prod_nombre NVARCHAR(200), @abrev_base VARCHAR(20),
                @stk_ant DECIMAL(14,4), @stk_post DECIMAL(14,4), @mov_id INT;

        DECLARE cur_desp CURSOR LOCAL FAST_FORWARD FOR
            SELECT id, producto_id, unidad_medida_id, cantidad, observacion
            FROM dbo.almacen_transferencia_detalles
            WHERE transferencia_id = @transferencia_id
            ORDER BY id ASC;

        OPEN cur_desp;
        FETCH NEXT FROM cur_desp INTO @det_id, @prod_id, @um_id, @cant, @det_obs;

        WHILE @@FETCH_STATUS = 0
        BEGIN
            SET @prod_activo = NULL; SET @prod_usa_stock = NULL;
            SELECT @prod_activo = p.activo, @prod_usa_stock = p.usa_stock, @prod_nombre = p.nombre, @abrev_base = ub.abreviatura
            FROM dbo.almacen_productos p
            INNER JOIN dbo.sunat_unidades_medida ub ON ub.id = p.unidad_base_id
            WHERE p.id = @prod_id;

            IF @prod_activo IS NULL OR @prod_activo = 0
            BEGIN
                CLOSE cur_desp; DEALLOCATE cur_desp;
                THROW 51206, N'Uno de los productos de la transferencia no existe o está dado de baja.', 1;
            END

            IF @prod_usa_stock = 0
            BEGIN
                CLOSE cur_desp; DEALLOCATE cur_desp;
                THROW 51207, N'Uno de los productos está configurado sin control de stock y no puede transferirse.', 1;
            END

            SET @factor = NULL;
            SELECT @factor = factor_conversion
            FROM dbo.almacen_producto_unidades
            WHERE producto_id = @prod_id AND unidad_medida_id = @um_id AND activo = 1;

            IF @factor IS NULL
            BEGIN
                CLOSE cur_desp; DEALLOCATE cur_desp;
                THROW 51208, N'Una unidad de medida de la transferencia ya no está configurada para el producto.', 1;
            END

            SET @cant_base = ROUND(@cant * @factor, 4);

            SET @stk_ant = 0;
            SELECT @stk_ant = stock_actual
            FROM dbo.almacen_stock WITH (UPDLOCK, HOLDLOCK)
            WHERE almacen_id = @origen_id AND producto_id = @prod_id;

            IF @stk_ant IS NULL SET @stk_ant = 0;

            IF @stk_ant < @cant_base
            BEGIN
                CLOSE cur_desp; DEALLOCATE cur_desp;
                DECLARE @msg_s NVARCHAR(400) = N'Stock insuficiente en almacén origen para "' + @prod_nombre
                    + N'". Disponible: ' + FORMAT(@stk_ant, '0.####') + N' ' + @abrev_base
                    + N', requerido: ' + FORMAT(@cant_base, '0.####') + N' ' + @abrev_base + N'.';
                THROW 51212, @msg_s, 1;
            END

            SET @stk_post = @stk_ant - @cant_base;

            UPDATE dbo.almacen_stock
            SET stock_actual = @stk_post, updated_at = GETDATE()
            WHERE almacen_id = @origen_id AND producto_id = @prod_id;

            DECLARE @obs_k NVARCHAR(1000) = LEFT(
                N'Transferencia ' + @codigo + N' (' + @motivo_nombre + N') → Destino: ' + @destino_nombre
                + CASE WHEN LEN(LTRIM(RTRIM(ISNULL(@det_obs, '')))) > 0 THEN N' — ' + LTRIM(RTRIM(@det_obs)) ELSE N'' END,
                1000
            );

            INSERT INTO dbo.almacen_movimientos (
                almacen_id, producto_id, tipo_movimiento, referencia_tipo, referencia_id,
                unidad_medida_id, cantidad_movimiento, factor_conversion, cantidad_base,
                variacion_stock, stock_anterior, stock_posterior, observacion, usuario_id
            )
            VALUES (
                @origen_id, @prod_id, 'TRANSFERENCIA_SALIDA', 'TRANSFERENCIA', @transferencia_id,
                @um_id, @cant, @factor, @cant_base,
                -@cant_base, @stk_ant, @stk_post, @obs_k, @usuario_uid
            );

            SET @mov_id = SCOPE_IDENTITY();

            UPDATE dbo.almacen_transferencia_detalles
            SET factor_conversion = @factor,
                cantidad_base = @cant_base,
                movimiento_salida_id = @mov_id,
                updated_at = GETDATE()
            WHERE id = @det_id;

            FETCH NEXT FROM cur_desp INTO @det_id, @prod_id, @um_id, @cant, @det_obs;
        END

        CLOSE cur_desp;
        DEALLOCATE cur_desp;

        UPDATE dbo.almacen_transferencias
        SET estado = 'EN_TRANSITO',
            despachado_por = @usuario_uid,
            despachado_at = GETDATE(),
            updated_at = GETDATE()
        WHERE id = @transferencia_id;

        IF @tran_propia = 1 COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF CURSOR_STATUS('local', 'cur_desp') >= 0
        BEGIN
            CLOSE cur_desp; DEALLOCATE cur_desp;
        END
        IF @tran_propia = 1 AND XACT_STATE() <> 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH

    IF @tran_propia = 1
        EXEC dbo.sp_almacen_obtener_transferencia_detalle @transferencia_id = @transferencia_id;
END
GO

-- Recibir Transferencia (EN_TRANSITO -> RECIBIDA: suma stock destino + Kardex TRANSFERENCIA_ENTRADA)
CREATE OR ALTER PROCEDURE dbo.sp_almacen_recibir_transferencia
    @transferencia_id INT,
    @usuario_id       NVARCHAR(36) = NULL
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
        DECLARE @origen_id INT, @destino_id INT, @estado VARCHAR(20), @codigo VARCHAR(30),
                @motivo_nombre NVARCHAR(120), @origen_nombre NVARCHAR(150);

        SELECT
            @origen_id = t.almacen_origen_id,
            @destino_id = t.almacen_destino_id,
            @estado = t.estado,
            @codigo = t.codigo,
            @motivo_nombre = mt.nombre,
            @origen_nombre = ao.nombre
        FROM dbo.almacen_transferencias t WITH (UPDLOCK, HOLDLOCK)
        INNER JOIN dbo.almacen_motivos_transferencia mt ON mt.id = t.motivo_transferencia_id
        INNER JOIN dbo.almacen_ubicaciones ao ON ao.id = t.almacen_origen_id
        WHERE t.id = @transferencia_id;

        IF @estado IS NULL
            THROW 51210, N'La transferencia solicitada no existe.', 1;

        IF @estado <> 'EN_TRANSITO'
        BEGIN
            DECLARE @msg_e NVARCHAR(300) = N'Solo se pueden recibir transferencias en estado EN_TRANSITO (estado actual: ' + @estado + N').';
            THROW 51211, @msg_e, 1;
        END

        IF NOT EXISTS (SELECT 1 FROM dbo.almacen_ubicaciones WHERE id = @destino_id AND tipo = 'ALMACEN' AND activo = 1)
            THROW 51201, N'El almacén destino no se encuentra activo.', 1;

        DECLARE @usuario_uid UNIQUEIDENTIFIER = TRY_CONVERT(UNIQUEIDENTIFIER, @usuario_id);
        IF @usuario_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE id = @usuario_uid)
            SET @usuario_uid = NULL;

        DECLARE @det_id INT, @prod_id INT, @um_id INT, @cant DECIMAL(14,4),
                @factor DECIMAL(14,4), @cant_base DECIMAL(14,4), @det_obs NVARCHAR(500),
                @stk_ant DECIMAL(14,4), @stk_post DECIMAL(14,4), @mov_id INT;

        DECLARE cur_rec CURSOR LOCAL FAST_FORWARD FOR
            SELECT id, producto_id, unidad_medida_id, cantidad, factor_conversion, cantidad_base, observacion
            FROM dbo.almacen_transferencia_detalles
            WHERE transferencia_id = @transferencia_id
            ORDER BY id ASC;

        OPEN cur_rec;
        FETCH NEXT FROM cur_rec INTO @det_id, @prod_id, @um_id, @cant, @factor, @cant_base, @det_obs;

        WHILE @@FETCH_STATUS = 0
        BEGIN
            IF EXISTS (SELECT 1 FROM dbo.almacen_stock WITH (UPDLOCK, HOLDLOCK) WHERE almacen_id = @destino_id AND producto_id = @prod_id)
            BEGIN
                SELECT @stk_ant = stock_actual
                FROM dbo.almacen_stock WITH (UPDLOCK, HOLDLOCK)
                WHERE almacen_id = @destino_id AND producto_id = @prod_id;

                SET @stk_post = @stk_ant + @cant_base;

                UPDATE dbo.almacen_stock
                SET stock_actual = @stk_post, updated_at = GETDATE()
                WHERE almacen_id = @destino_id AND producto_id = @prod_id;
            END
            ELSE
            BEGIN
                SET @stk_ant = 0;
                SET @stk_post = @cant_base;

                INSERT INTO dbo.almacen_stock (almacen_id, producto_id, stock_actual)
                VALUES (@destino_id, @prod_id, @stk_post);
            END

            DECLARE @obs_k NVARCHAR(1000) = LEFT(
                N'Recepción Transferencia ' + @codigo + N' (' + @motivo_nombre + N') ← Origen: ' + @origen_nombre
                + CASE WHEN LEN(LTRIM(RTRIM(ISNULL(@det_obs, '')))) > 0 THEN N' — ' + LTRIM(RTRIM(@det_obs)) ELSE N'' END,
                1000
            );

            INSERT INTO dbo.almacen_movimientos (
                almacen_id, producto_id, tipo_movimiento, referencia_tipo, referencia_id,
                unidad_medida_id, cantidad_movimiento, factor_conversion, cantidad_base,
                variacion_stock, stock_anterior, stock_posterior, observacion, usuario_id
            )
            VALUES (
                @destino_id, @prod_id, 'TRANSFERENCIA_ENTRADA', 'TRANSFERENCIA', @transferencia_id,
                @um_id, @cant, @factor, @cant_base,
                @cant_base, @stk_ant, @stk_post, @obs_k, @usuario_uid
            );

            SET @mov_id = SCOPE_IDENTITY();

            UPDATE dbo.almacen_transferencia_detalles
            SET movimiento_entrada_id = @mov_id, updated_at = GETDATE()
            WHERE id = @det_id;

            FETCH NEXT FROM cur_rec INTO @det_id, @prod_id, @um_id, @cant, @factor, @cant_base, @det_obs;
        END

        CLOSE cur_rec;
        DEALLOCATE cur_rec;

        UPDATE dbo.almacen_transferencias
        SET estado = 'RECIBIDA',
            recibido_por = @usuario_uid,
            recibido_at = GETDATE(),
            updated_at = GETDATE()
        WHERE id = @transferencia_id;

        IF @tran_propia = 1 COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF CURSOR_STATUS('local', 'cur_rec') >= 0
        BEGIN
            CLOSE cur_rec; DEALLOCATE cur_rec;
        END
        IF @tran_propia = 1 AND XACT_STATE() <> 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH

    IF @tran_propia = 1
        EXEC dbo.sp_almacen_obtener_transferencia_detalle @transferencia_id = @transferencia_id;
END
GO

-- Registrar Transferencia (BORRADOR | DESPACHAR | RECIBIR_INMEDIATO en 1 transacción atómica)
CREATE OR ALTER PROCEDURE dbo.sp_almacen_registrar_transferencia
    @almacen_origen_id       INT,
    @almacen_destino_id      INT,
    @motivo_transferencia_id INT,
    @local_destino_id        INT           = NULL,
    @fecha_transferencia     DATETIME2     = NULL,
    @referencia_documento    NVARCHAR(100) = NULL,
    @observacion             NVARCHAR(1000)= NULL,
    @detalles_json           NVARCHAR(MAX),
    @accion_inicial          VARCHAR(20)   = 'BORRADOR', -- BORRADOR | DESPACHAR | RECIBIR_INMEDIATO
    @usuario_id              NVARCHAR(36)  = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    SET @accion_inicial = UPPER(LTRIM(RTRIM(ISNULL(@accion_inicial, 'BORRADOR'))));
    IF @accion_inicial NOT IN ('BORRADOR', 'DESPACHAR', 'RECIBIR_INMEDIATO')
        SET @accion_inicial = 'BORRADOR';

    IF @almacen_origen_id = @almacen_destino_id
        THROW 51202, N'El almacén de origen y el almacén de destino no pueden ser el mismo.', 1;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_ubicaciones WHERE id = @almacen_origen_id AND tipo = 'ALMACEN' AND activo = 1)
        THROW 51200, N'El almacén de origen no existe o está inactivo.', 1;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_ubicaciones WHERE id = @almacen_destino_id AND tipo = 'ALMACEN' AND activo = 1)
        THROW 51201, N'El almacén de destino no existe o está inactivo.', 1;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_motivos_transferencia WHERE id = @motivo_transferencia_id AND activo = 1)
        THROW 51203, N'El motivo o caso de transferencia seleccionado no existe o está inactivo.', 1;

    IF @local_destino_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.locales WHERE id = @local_destino_id AND activo = 1)
        THROW 51204, N'El local destino seleccionado no existe o está inactivo.', 1;

    IF @detalles_json IS NULL OR ISJSON(@detalles_json) <> 1
        THROW 51205, N'El detalle de productos enviado es inválido.', 1;

    DECLARE @detalles TABLE (
        orden INT IDENTITY(1,1), producto_id INT, unidad_medida_id INT,
        cantidad DECIMAL(14,4), observacion NVARCHAR(500)
    );

    INSERT INTO @detalles (producto_id, unidad_medida_id, cantidad, observacion)
    SELECT productoId, unidadMedidaId, cantidad, NULLIF(LTRIM(RTRIM(observacion)), '')
    FROM OPENJSON(@detalles_json)
    WITH (
        productoId INT '$.productoId', unidadMedidaId INT '$.unidadMedidaId',
        cantidad DECIMAL(14,4) '$.cantidad', observacion NVARCHAR(500) '$.observacion'
    );

    IF NOT EXISTS (SELECT 1 FROM @detalles)
        THROW 51205, N'Debe agregar al menos un producto a la transferencia.', 1;

    IF EXISTS (SELECT 1 FROM @detalles WHERE cantidad IS NULL OR cantidad <= 0)
        THROW 51209, N'Todas las cantidades a transferir deben ser estrictamente mayores a cero.', 1;

    IF EXISTS (
        SELECT 1 FROM @detalles d
        LEFT JOIN dbo.almacen_productos p ON p.id = d.producto_id AND p.activo = 1
        WHERE p.id IS NULL
    )
        THROW 51206, N'Uno o más productos seleccionados no existen o están dados de baja.', 1;

    IF EXISTS (
        SELECT 1 FROM @detalles d
        INNER JOIN dbo.almacen_productos p ON p.id = d.producto_id
        WHERE p.usa_stock = 0
    )
        THROW 51207, N'Uno o más productos están configurados sin control de stock y no pueden transferirse.', 1;

    IF EXISTS (
        SELECT 1 FROM @detalles d
        LEFT JOIN dbo.almacen_producto_unidades pu
          ON pu.producto_id = d.producto_id AND pu.unidad_medida_id = d.unidad_medida_id AND pu.activo = 1
        WHERE pu.id IS NULL
    )
        THROW 51208, N'Una o más unidades de medida no están configuradas para el producto seleccionado.', 1;

    DECLARE @usuario_uid UNIQUEIDENTIFIER = TRY_CONVERT(UNIQUEIDENTIFIER, @usuario_id);
    IF @usuario_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE id = @usuario_uid)
        SET @usuario_uid = NULL;

    SET @referencia_documento = NULLIF(LTRIM(RTRIM(ISNULL(@referencia_documento, ''))), '');
    SET @observacion = NULLIF(LTRIM(RTRIM(ISNULL(@observacion, ''))), '');

    DECLARE @nuevo_num INT, @prefijo VARCHAR(10), @longitud INT, @codigo VARCHAR(30), @trf_id INT;

    BEGIN TRANSACTION;
    BEGIN TRY
        SELECT @nuevo_num = ultimo_numero + 1, @prefijo = prefijo, @longitud = longitud_correlativo
        FROM dbo.almacen_secuencias WITH (UPDLOCK, HOLDLOCK)
        WHERE clave = 'TRANSFERENCIA';

        IF @nuevo_num IS NULL
        BEGIN
            INSERT INTO dbo.almacen_secuencias (clave, prefijo, ultimo_numero, longitud_correlativo)
            VALUES ('TRANSFERENCIA', 'TRF', 1, 6);
            SET @nuevo_num = 1; SET @prefijo = 'TRF'; SET @longitud = 6;
        END
        ELSE
        BEGIN
            UPDATE dbo.almacen_secuencias SET ultimo_numero = @nuevo_num, updated_at = GETDATE() WHERE clave = 'TRANSFERENCIA';
        END

        SET @codigo = @prefijo + '-' + RIGHT(REPLICATE('0', @longitud) + CAST(@nuevo_num AS VARCHAR(12)), @longitud);

        INSERT INTO dbo.almacen_transferencias (
            codigo, almacen_origen_id, almacen_destino_id, motivo_transferencia_id,
            local_destino_id, fecha_transferencia, referencia_documento, observacion,
            estado, creado_por
        )
        VALUES (
            @codigo, @almacen_origen_id, @almacen_destino_id, @motivo_transferencia_id,
            @local_destino_id, ISNULL(@fecha_transferencia, GETDATE()), @referencia_documento, @observacion,
            'BORRADOR', @usuario_uid
        );

        SET @trf_id = SCOPE_IDENTITY();

        INSERT INTO dbo.almacen_transferencia_detalles (
            transferencia_id, producto_id, unidad_medida_id, cantidad,
            factor_conversion, cantidad_base, observacion
        )
        SELECT
            @trf_id, d.producto_id, d.unidad_medida_id, d.cantidad,
            pu.factor_conversion, ROUND(d.cantidad * pu.factor_conversion, 4), d.observacion
        FROM @detalles d
        INNER JOIN dbo.almacen_producto_unidades pu
          ON pu.producto_id = d.producto_id AND pu.unidad_medida_id = d.unidad_medida_id AND pu.activo = 1
        ORDER BY d.orden ASC;

        IF @accion_inicial IN ('DESPACHAR', 'RECIBIR_INMEDIATO')
        BEGIN
            EXEC dbo.sp_almacen_despachar_transferencia @transferencia_id = @trf_id, @usuario_id = @usuario_id;
        END

        IF @accion_inicial = 'RECIBIR_INMEDIATO'
        BEGIN
            EXEC dbo.sp_almacen_recibir_transferencia @transferencia_id = @trf_id, @usuario_id = @usuario_id;
        END

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH

    EXEC dbo.sp_almacen_obtener_transferencia_detalle @transferencia_id = @trf_id;
END
GO

-- Editar Transferencia (solo en BORRADOR)
CREATE OR ALTER PROCEDURE dbo.sp_almacen_editar_transferencia
    @transferencia_id        INT,
    @almacen_origen_id       INT,
    @almacen_destino_id      INT,
    @motivo_transferencia_id INT,
    @local_destino_id        INT           = NULL,
    @fecha_transferencia     DATETIME2     = NULL,
    @referencia_documento    NVARCHAR(100) = NULL,
    @observacion             NVARCHAR(1000)= NULL,
    @detalles_json           NVARCHAR(MAX)
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @estado VARCHAR(20);
    SELECT @estado = estado FROM dbo.almacen_transferencias WHERE id = @transferencia_id;

    IF @estado IS NULL
        THROW 51210, N'La transferencia solicitada no existe.', 1;

    IF @estado <> 'BORRADOR'
        THROW 51211, N'Solo se pueden editar transferencias que se encuentren en estado BORRADOR.', 1;

    IF @almacen_origen_id = @almacen_destino_id
        THROW 51202, N'El almacén de origen y el almacén de destino no pueden ser el mismo.', 1;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_ubicaciones WHERE id = @almacen_origen_id AND tipo = 'ALMACEN' AND activo = 1)
        THROW 51200, N'El almacén de origen no existe o está inactivo.', 1;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_ubicaciones WHERE id = @almacen_destino_id AND tipo = 'ALMACEN' AND activo = 1)
        THROW 51201, N'El almacén de destino no existe o está inactivo.', 1;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_motivos_transferencia WHERE id = @motivo_transferencia_id AND activo = 1)
        THROW 51203, N'El motivo o caso de transferencia seleccionado no existe o está inactivo.', 1;

    IF @local_destino_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.locales WHERE id = @local_destino_id AND activo = 1)
        THROW 51204, N'El local destino seleccionado no existe o está inactivo.', 1;

    IF @detalles_json IS NULL OR ISJSON(@detalles_json) <> 1
        THROW 51205, N'El detalle de productos enviado es inválido.', 1;

    DECLARE @detalles TABLE (
        orden INT IDENTITY(1,1), producto_id INT, unidad_medida_id INT,
        cantidad DECIMAL(14,4), observacion NVARCHAR(500)
    );

    INSERT INTO @detalles (producto_id, unidad_medida_id, cantidad, observacion)
    SELECT productoId, unidadMedidaId, cantidad, NULLIF(LTRIM(RTRIM(observacion)), '')
    FROM OPENJSON(@detalles_json)
    WITH (
        productoId INT '$.productoId', unidadMedidaId INT '$.unidadMedidaId',
        cantidad DECIMAL(14,4) '$.cantidad', observacion NVARCHAR(500) '$.observacion'
    );

    IF NOT EXISTS (SELECT 1 FROM @detalles)
        THROW 51205, N'Debe mantener al menos un producto en la transferencia.', 1;

    IF EXISTS (SELECT 1 FROM @detalles WHERE cantidad IS NULL OR cantidad <= 0)
        THROW 51209, N'Todas las cantidades a transferir deben ser estrictamente mayores a cero.', 1;

    IF EXISTS (SELECT 1 FROM @detalles d LEFT JOIN dbo.almacen_productos p ON p.id = d.producto_id AND p.activo = 1 WHERE p.id IS NULL)
        THROW 51206, N'Uno o más productos seleccionados no existen o están dados de baja.', 1;

    IF EXISTS (SELECT 1 FROM @detalles d INNER JOIN dbo.almacen_productos p ON p.id = d.producto_id WHERE p.usa_stock = 0)
        THROW 51207, N'Uno o más productos están configurados sin control de stock y no pueden transferirse.', 1;

    IF EXISTS (
        SELECT 1 FROM @detalles d
        LEFT JOIN dbo.almacen_producto_unidades pu
          ON pu.producto_id = d.producto_id AND pu.unidad_medida_id = d.unidad_medida_id AND pu.activo = 1
        WHERE pu.id IS NULL
    )
        THROW 51208, N'Una o más unidades de medida no están configuradas para el producto seleccionado.', 1;

    SET @referencia_documento = NULLIF(LTRIM(RTRIM(ISNULL(@referencia_documento, ''))), '');
    SET @observacion = NULLIF(LTRIM(RTRIM(ISNULL(@observacion, ''))), '');

    BEGIN TRANSACTION;
    BEGIN TRY
        UPDATE dbo.almacen_transferencias
        SET almacen_origen_id = @almacen_origen_id,
            almacen_destino_id = @almacen_destino_id,
            motivo_transferencia_id = @motivo_transferencia_id,
            local_destino_id = @local_destino_id,
            fecha_transferencia = ISNULL(@fecha_transferencia, fecha_transferencia),
            referencia_documento = @referencia_documento,
            observacion = @observacion,
            updated_at = GETDATE()
        WHERE id = @transferencia_id;

        DELETE FROM dbo.almacen_transferencia_detalles WHERE transferencia_id = @transferencia_id;

        INSERT INTO dbo.almacen_transferencia_detalles (
            transferencia_id, producto_id, unidad_medida_id, cantidad,
            factor_conversion, cantidad_base, observacion
        )
        SELECT
            @transferencia_id, d.producto_id, d.unidad_medida_id, d.cantidad,
            pu.factor_conversion, ROUND(d.cantidad * pu.factor_conversion, 4), d.observacion
        FROM @detalles d
        INNER JOIN dbo.almacen_producto_unidades pu
          ON pu.producto_id = d.producto_id AND pu.unidad_medida_id = d.unidad_medida_id AND pu.activo = 1
        ORDER BY d.orden ASC;

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH

    EXEC dbo.sp_almacen_obtener_transferencia_detalle @transferencia_id = @transferencia_id;
END
GO

-- Anular Transferencia (con reversión atómica según estado BORRADOR / EN_TRANSITO / RECIBIDA)
CREATE OR ALTER PROCEDURE dbo.sp_almacen_anular_transferencia
    @transferencia_id INT,
    @motivo_anulacion NVARCHAR(500),
    @usuario_id       NVARCHAR(36) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    SET @motivo_anulacion = LTRIM(RTRIM(ISNULL(@motivo_anulacion, '')));
    IF LEN(@motivo_anulacion) < 5
        THROW 51213, N'El motivo de anulación es obligatorio (mínimo 5 caracteres).', 1;

    DECLARE @usuario_uid UNIQUEIDENTIFIER = TRY_CONVERT(UNIQUEIDENTIFIER, @usuario_id);
    IF @usuario_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE id = @usuario_uid)
        SET @usuario_uid = NULL;

    BEGIN TRANSACTION;
    BEGIN TRY
        DECLARE @origen_id INT, @destino_id INT, @estado VARCHAR(20), @codigo VARCHAR(30);

        SELECT
            @origen_id = almacen_origen_id,
            @destino_id = almacen_destino_id,
            @estado = estado,
            @codigo = codigo
        FROM dbo.almacen_transferencias WITH (UPDLOCK, HOLDLOCK)
        WHERE id = @transferencia_id;

        IF @estado IS NULL
            THROW 51210, N'La transferencia solicitada no existe.', 1;

        IF @estado = 'ANULADA'
            THROW 51211, N'La transferencia ya se encuentra anulada.', 1;

        IF @estado IN ('EN_TRANSITO', 'RECIBIDA')
        BEGIN
            DECLARE @det_id INT, @prod_id INT, @um_id INT, @cant DECIMAL(14,4),
                    @factor DECIMAL(14,4), @cant_base DECIMAL(14,4),
                    @prod_nombre NVARCHAR(200), @abrev_base VARCHAR(20),
                    @stk_ant DECIMAL(14,4), @stk_post DECIMAL(14,4),
                    @mov_rev_dest INT, @mov_rev_orig INT;

            DECLARE cur_anu CURSOR LOCAL FAST_FORWARD FOR
                SELECT d.id, d.producto_id, d.unidad_medida_id, d.cantidad, d.factor_conversion, d.cantidad_base, p.nombre, ub.abreviatura
                FROM dbo.almacen_transferencia_detalles d
                INNER JOIN dbo.almacen_productos p ON p.id = d.producto_id
                INNER JOIN dbo.sunat_unidades_medida ub ON ub.id = p.unidad_base_id
                WHERE d.transferencia_id = @transferencia_id
                ORDER BY d.id ASC;

            OPEN cur_anu;
            FETCH NEXT FROM cur_anu INTO @det_id, @prod_id, @um_id, @cant, @factor, @cant_base, @prod_nombre, @abrev_base;

            WHILE @@FETCH_STATUS = 0
            BEGIN
                SET @mov_rev_dest = NULL;
                SET @mov_rev_orig = NULL;

                -- 1) Si estaba RECIBIDA, primero descontar del almacén destino (validando que no quede negativo)
                IF @estado = 'RECIBIDA'
                BEGIN
                    SET @stk_ant = 0;
                    SELECT @stk_ant = stock_actual
                    FROM dbo.almacen_stock WITH (UPDLOCK, HOLDLOCK)
                    WHERE almacen_id = @destino_id AND producto_id = @prod_id;

                    IF @stk_ant IS NULL SET @stk_ant = 0;
                    IF @stk_ant < @cant_base
                    BEGIN
                        CLOSE cur_anu; DEALLOCATE cur_anu;
                        DECLARE @msg_d NVARCHAR(400) = N'No se puede anular la transferencia: el almacén destino ya consumió parte del stock de "'
                            + @prod_nombre + N'" (disponible: ' + FORMAT(@stk_ant, '0.####') + N' ' + @abrev_base
                            + N', a revertir: ' + FORMAT(@cant_base, '0.####') + N' ' + @abrev_base + N').';
                        THROW 51212, @msg_d, 1;
                    END

                    SET @stk_post = @stk_ant - @cant_base;
                    UPDATE dbo.almacen_stock SET stock_actual = @stk_post, updated_at = GETDATE()
                    WHERE almacen_id = @destino_id AND producto_id = @prod_id;

                    INSERT INTO dbo.almacen_movimientos (
                        almacen_id, producto_id, tipo_movimiento, referencia_tipo, referencia_id,
                        unidad_medida_id, cantidad_movimiento, factor_conversion, cantidad_base,
                        variacion_stock, stock_anterior, stock_posterior, observacion, usuario_id
                    )
                    VALUES (
                        @destino_id, @prod_id, 'REVERSION_TRANSFERENCIA', 'TRANSFERENCIA', @transferencia_id,
                        @um_id, @cant, @factor, @cant_base,
                        -@cant_base, @stk_ant, @stk_post,
                        LEFT(N'Anulación Transferencia ' + @codigo + N' (reversión destino): ' + @motivo_anulacion, 1000),
                        @usuario_uid
                    );
                    SET @mov_rev_dest = SCOPE_IDENTITY();
                END

                -- 2) Devolver stock al almacén origen
                IF EXISTS (SELECT 1 FROM dbo.almacen_stock WITH (UPDLOCK, HOLDLOCK) WHERE almacen_id = @origen_id AND producto_id = @prod_id)
                BEGIN
                    SELECT @stk_ant = stock_actual
                    FROM dbo.almacen_stock WITH (UPDLOCK, HOLDLOCK)
                    WHERE almacen_id = @origen_id AND producto_id = @prod_id;

                    SET @stk_post = @stk_ant + @cant_base;
                    UPDATE dbo.almacen_stock SET stock_actual = @stk_post, updated_at = GETDATE()
                    WHERE almacen_id = @origen_id AND producto_id = @prod_id;
                END
                ELSE
                BEGIN
                    SET @stk_ant = 0;
                    SET @stk_post = @cant_base;
                    INSERT INTO dbo.almacen_stock (almacen_id, producto_id, stock_actual)
                    VALUES (@origen_id, @prod_id, @stk_post);
                END

                INSERT INTO dbo.almacen_movimientos (
                    almacen_id, producto_id, tipo_movimiento, referencia_tipo, referencia_id,
                    unidad_medida_id, cantidad_movimiento, factor_conversion, cantidad_base,
                    variacion_stock, stock_anterior, stock_posterior, observacion, usuario_id
                )
                VALUES (
                    @origen_id, @prod_id, 'REVERSION_TRANSFERENCIA', 'TRANSFERENCIA', @transferencia_id,
                    @um_id, @cant, @factor, @cant_base,
                    @cant_base, @stk_ant, @stk_post,
                    LEFT(N'Anulación Transferencia ' + @codigo + N' (retorno a origen): ' + @motivo_anulacion, 1000),
                    @usuario_uid
                );
                SET @mov_rev_orig = SCOPE_IDENTITY();

                UPDATE dbo.almacen_transferencia_detalles
                SET movimiento_reversion_origen_id = @mov_rev_orig,
                    movimiento_reversion_destino_id = @mov_rev_dest,
                    updated_at = GETDATE()
                WHERE id = @det_id;

                FETCH NEXT FROM cur_anu INTO @det_id, @prod_id, @um_id, @cant, @factor, @cant_base, @prod_nombre, @abrev_base;
            END

            CLOSE cur_anu;
            DEALLOCATE cur_anu;
        END

        UPDATE dbo.almacen_transferencias
        SET estado = 'ANULADA',
            motivo_anulacion = @motivo_anulacion,
            anulado_por = @usuario_uid,
            anulado_at = GETDATE(),
            updated_at = GETDATE()
        WHERE id = @transferencia_id;

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF CURSOR_STATUS('local', 'cur_anu') >= 0
        BEGIN
            CLOSE cur_anu; DEALLOCATE cur_anu;
        END
        IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH

    EXEC dbo.sp_almacen_obtener_transferencia_detalle @transferencia_id = @transferencia_id;
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_almacen_listar_transferencias
    @almacen_origen_id       INT           = NULL,
    @almacen_destino_id      INT           = NULL,
    @local_destino_id        INT           = NULL,
    @motivo_transferencia_id INT           = NULL,
    @estado                  VARCHAR(20)   = 'TODOS',
    @fecha_desde             DATE          = NULL,
    @fecha_hasta             DATE          = NULL,
    @search                  NVARCHAR(200) = NULL,
    @page                    INT           = 1,
    @limit                   INT           = 10
AS
BEGIN
    SET NOCOUNT ON;

    IF @page IS NULL OR @page < 1 SET @page = 1;
    IF @limit IS NULL OR @limit < 1 SET @limit = 10;
    IF @limit > 100 SET @limit = 100;

    SET @estado = UPPER(LTRIM(RTRIM(ISNULL(@estado, 'TODOS'))));
    SET @search = NULLIF(LTRIM(RTRIM(ISNULL(@search, ''))), '');
    DECLARE @offset INT = (@page - 1) * @limit;

    SELECT
        t.id,
        t.codigo,
        t.almacen_origen_id,
        ao.codigo AS almacen_origen_codigo,
        ao.nombre AS almacen_origen_nombre,
        t.almacen_destino_id,
        ad.codigo AS almacen_destino_codigo,
        ad.nombre AS almacen_destino_nombre,
        t.motivo_transferencia_id,
        mt.codigo AS motivo_codigo,
        mt.nombre AS motivo_nombre,
        t.local_destino_id,
        ld.codigo AS local_destino_codigo,
        ld.nombre AS local_destino_nombre,
        t.fecha_transferencia,
        t.referencia_documento,
        t.observacion,
        t.estado,
        CAST(t.creado_por AS NVARCHAR(36)) AS creado_por,
        uc.nombre_completo AS creado_por_nombre,
        t.despachado_at,
        t.recibido_at,
        t.anulado_at,
        ISNULL(agg.total_lineas, 0) AS total_lineas,
        ISNULL(agg.total_cantidad_base, 0) AS total_cantidad_base,
        COUNT(1) OVER() AS total_registros
    FROM dbo.almacen_transferencias t
    INNER JOIN dbo.almacen_ubicaciones ao ON ao.id = t.almacen_origen_id
    INNER JOIN dbo.almacen_ubicaciones ad ON ad.id = t.almacen_destino_id
    INNER JOIN dbo.almacen_motivos_transferencia mt ON mt.id = t.motivo_transferencia_id
    LEFT JOIN dbo.locales ld ON ld.id = t.local_destino_id
    LEFT JOIN dbo.usuarios uc ON uc.id = t.creado_por
    OUTER APPLY (
        SELECT COUNT(1) AS total_lineas, ISNULL(SUM(d.cantidad_base), 0) AS total_cantidad_base
        FROM dbo.almacen_transferencia_detalles d
        WHERE d.transferencia_id = t.id
    ) agg
    WHERE (@almacen_origen_id IS NULL OR t.almacen_origen_id = @almacen_origen_id)
      AND (@almacen_destino_id IS NULL OR t.almacen_destino_id = @almacen_destino_id)
      AND (@local_destino_id IS NULL OR t.local_destino_id = @local_destino_id)
      AND (@motivo_transferencia_id IS NULL OR t.motivo_transferencia_id = @motivo_transferencia_id)
      AND (@estado = 'TODOS' OR t.estado = @estado)
      AND (@fecha_desde IS NULL OR CAST(t.fecha_transferencia AS DATE) >= @fecha_desde)
      AND (@fecha_hasta IS NULL OR CAST(t.fecha_transferencia AS DATE) <= @fecha_hasta)
      AND (
            @search IS NULL
            OR t.codigo LIKE '%' + @search + '%'
            OR ISNULL(t.referencia_documento, '') LIKE '%' + @search + '%'
            OR ISNULL(t.observacion, '') LIKE '%' + @search + '%'
            OR ao.nombre LIKE '%' + @search + '%'
            OR ad.nombre LIKE '%' + @search + '%'
            OR ISNULL(ld.nombre, '') LIKE '%' + @search + '%'
            OR EXISTS (
                SELECT 1 FROM dbo.almacen_transferencia_detalles d2
                INNER JOIN dbo.almacen_productos p2 ON p2.id = d2.producto_id
                WHERE d2.transferencia_id = t.id
                  AND (p2.nombre LIKE '%' + @search + '%' OR p2.codigo LIKE '%' + @search + '%')
            )
          )
    ORDER BY t.fecha_transferencia DESC, t.id DESC
    OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;
END
GO

PRINT 'Migración 049_locales_almacenes_kardex_transferencias aplicada correctamente.';
GO
