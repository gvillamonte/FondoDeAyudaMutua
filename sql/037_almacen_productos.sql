-- ==============================================================================
-- MIGRACIÓN 037: Módulo Almacén — Submódulo Productos (3FN + SUNAT + SP/FN)
-- Base de datos: DBCIPBeneficios (SQL Server)
-- Estándares:
--   - PK numérica INT IDENTITY(1,1) en todas las tablas nuevas
--   - Normalización estricta hasta Tercera Forma Normal (3FN)
--   - Integridad referencial física (FKs, UNIQUE, CHECK, índices filtrados)
--   - Lógica de negocio concentrada en Funciones y Procedimientos Almacenados
--   - Script 100% idempotente (puede re-ejecutarse sin pérdida de datos)
-- ==============================================================================

USE DBCIPBeneficios;
GO

SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

-- ==============================================================================
-- 1. TABLAS NORMALIZADAS (3FN)
-- ==============================================================================

-- 1.1 Catálogo oficial de Unidades de Medida SUNAT (Catálogo N.º 03 - UN/ECE rec 20)
IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.sunat_unidades_medida') AND type = 'U')
BEGIN
    CREATE TABLE dbo.sunat_unidades_medida (
        id                  INT IDENTITY(1,1) NOT NULL,
        codigo_sunat        VARCHAR(10)       NOT NULL,
        nombre              NVARCHAR(100)     NOT NULL,
        abreviatura         VARCHAR(20)       NOT NULL,
        permite_decimales   BIT               NOT NULL CONSTRAINT DF_sunat_um_decimales DEFAULT (0),
        activo              BIT               NOT NULL CONSTRAINT DF_sunat_um_activo DEFAULT (1),
        created_at          DATETIME2         NOT NULL CONSTRAINT DF_sunat_um_created DEFAULT (GETDATE()),
        updated_at          DATETIME2         NOT NULL CONSTRAINT DF_sunat_um_updated DEFAULT (GETDATE()),

        CONSTRAINT PK_sunat_unidades_medida PRIMARY KEY CLUSTERED (id),
        CONSTRAINT UQ_sunat_unidades_medida_codigo UNIQUE (codigo_sunat)
    );
    CREATE INDEX IX_sunat_unidades_medida_activo ON dbo.sunat_unidades_medida (activo, nombre);
END
GO

-- 1.2 Catálogo normalizado de Categorías de Almacén (evita dependencias transitivas en productos)
IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.almacen_categorias') AND type = 'U')
BEGIN
    CREATE TABLE dbo.almacen_categorias (
        id                  INT IDENTITY(1,1) NOT NULL,
        codigo              VARCHAR(20)       NOT NULL,
        nombre              NVARCHAR(120)     NOT NULL,
        descripcion         NVARCHAR(500)     NULL,
        activo              BIT               NOT NULL CONSTRAINT DF_almacen_cat_activo DEFAULT (1),
        created_at          DATETIME2         NOT NULL CONSTRAINT DF_almacen_cat_created DEFAULT (GETDATE()),
        updated_at          DATETIME2         NOT NULL CONSTRAINT DF_almacen_cat_updated DEFAULT (GETDATE()),

        CONSTRAINT PK_almacen_categorias PRIMARY KEY CLUSTERED (id),
        CONSTRAINT UQ_almacen_categorias_codigo UNIQUE (codigo),
        CONSTRAINT UQ_almacen_categorias_nombre UNIQUE (nombre)
    );
    CREATE INDEX IX_almacen_categorias_activo ON dbo.almacen_categorias (activo, nombre);
END
GO

-- 1.3 Control atómico de correlativos de Almacén
IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.almacen_secuencias') AND type = 'U')
BEGIN
    CREATE TABLE dbo.almacen_secuencias (
        id                    INT IDENTITY(1,1) NOT NULL,
        clave                 VARCHAR(30)       NOT NULL,
        prefijo               VARCHAR(10)       NOT NULL,
        ultimo_numero         INT               NOT NULL CONSTRAINT DF_almacen_sec_ultimo DEFAULT (0),
        longitud_correlativo  INT               NOT NULL CONSTRAINT DF_almacen_sec_long DEFAULT (6),
        created_at            DATETIME2         NOT NULL CONSTRAINT DF_almacen_sec_created DEFAULT (GETDATE()),
        updated_at            DATETIME2         NOT NULL CONSTRAINT DF_almacen_sec_updated DEFAULT (GETDATE()),

        CONSTRAINT PK_almacen_secuencias PRIMARY KEY CLUSTERED (id),
        CONSTRAINT UQ_almacen_secuencias_clave UNIQUE (clave),
        CONSTRAINT CK_almacen_secuencias_ultimo CHECK (ultimo_numero >= 0),
        CONSTRAINT CK_almacen_secuencias_long CHECK (longitud_correlativo BETWEEN 4 AND 9)
    );
END
GO

-- 1.4 Maestro de Productos (3FN)
IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.almacen_productos') AND type = 'U')
BEGIN
    CREATE TABLE dbo.almacen_productos (
        id                  INT IDENTITY(1,1) NOT NULL,
        codigo              VARCHAR(30)       NOT NULL,
        codigo_barras       VARCHAR(50)       NOT NULL,
        nombre              NVARCHAR(200)     NOT NULL,
        descripcion         NVARCHAR(1000)    NULL,
        categoria_id        INT               NOT NULL,
        unidad_base_id      INT               NOT NULL,
        stock_minimo        DECIMAL(14,4)     NOT NULL CONSTRAINT DF_almacen_prod_stock_min DEFAULT (0),
        activo              BIT               NOT NULL CONSTRAINT DF_almacen_prod_activo DEFAULT (1),
        motivo_baja         NVARCHAR(500)     NULL,
        fecha_baja          DATETIME2         NULL,
        dado_de_baja_por    UNIQUEIDENTIFIER  NULL,
        creado_por          UNIQUEIDENTIFIER  NULL,
        actualizado_por     UNIQUEIDENTIFIER  NULL,
        created_at          DATETIME2         NOT NULL CONSTRAINT DF_almacen_prod_created DEFAULT (GETDATE()),
        updated_at          DATETIME2         NOT NULL CONSTRAINT DF_almacen_prod_updated DEFAULT (GETDATE()),

        CONSTRAINT PK_almacen_productos PRIMARY KEY CLUSTERED (id),
        CONSTRAINT UQ_almacen_productos_codigo UNIQUE (codigo),
        CONSTRAINT UQ_almacen_productos_codigo_barras UNIQUE (codigo_barras),
        CONSTRAINT CK_almacen_productos_stock_minimo CHECK (stock_minimo >= 0),
        CONSTRAINT FK_almacen_productos_almacen_categorias
            FOREIGN KEY (categoria_id) REFERENCES dbo.almacen_categorias(id),
        CONSTRAINT FK_almacen_productos_sunat_unidades_medida
            FOREIGN KEY (unidad_base_id) REFERENCES dbo.sunat_unidades_medida(id),
        CONSTRAINT FK_almacen_productos_usuario_creador
            FOREIGN KEY (creado_por) REFERENCES dbo.usuarios(id),
        CONSTRAINT FK_almacen_productos_usuario_editor
            FOREIGN KEY (actualizado_por) REFERENCES dbo.usuarios(id),
        CONSTRAINT FK_almacen_productos_usuario_baja
            FOREIGN KEY (dado_de_baja_por) REFERENCES dbo.usuarios(id)
    );

    CREATE INDEX IX_almacen_productos_nombre ON dbo.almacen_productos (nombre);
    CREATE INDEX IX_almacen_productos_categoria_id ON dbo.almacen_productos (categoria_id);
    CREATE INDEX IX_almacen_productos_unidad_base_id ON dbo.almacen_productos (unidad_base_id);
    CREATE INDEX IX_almacen_productos_activo_created ON dbo.almacen_productos (activo, created_at DESC);
END
GO

-- 1.5 Presentaciones / Unidades de Medida y Factores de Conversión por Producto (3FN)
-- Regla: factor_conversion representa cuántas UNIDADES BASE equivale 1 unidad de esta presentación.
-- Ejemplo: Unidad Base = NIU (factor = 1). Paquete x12 = PK (factor = 12). Caja x12 paquetes = BX (factor = 144).
IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.almacen_producto_unidades') AND type = 'U')
BEGIN
    CREATE TABLE dbo.almacen_producto_unidades (
        id                          INT IDENTITY(1,1) NOT NULL,
        producto_id                 INT               NOT NULL,
        unidad_medida_id            INT               NOT NULL,
        factor_conversion           DECIMAL(14,4)     NOT NULL,
        es_unidad_base              BIT               NOT NULL CONSTRAINT DF_almacen_pu_base DEFAULT (0),
        es_unidad_compra            BIT               NOT NULL CONSTRAINT DF_almacen_pu_compra DEFAULT (0),
        es_unidad_venta             BIT               NOT NULL CONSTRAINT DF_almacen_pu_venta DEFAULT (0),
        precio_compra_ref           DECIMAL(12,2)     NULL,
        precio_venta_ref            DECIMAL(12,2)     NULL,
        codigo_barras_presentacion  VARCHAR(50)       NULL,
        activo                      BIT               NOT NULL CONSTRAINT DF_almacen_pu_activo DEFAULT (1),
        created_at                  DATETIME2         NOT NULL CONSTRAINT DF_almacen_pu_created DEFAULT (GETDATE()),
        updated_at                  DATETIME2         NOT NULL CONSTRAINT DF_almacen_pu_updated DEFAULT (GETDATE()),

        CONSTRAINT PK_almacen_producto_unidades PRIMARY KEY CLUSTERED (id),
        CONSTRAINT UQ_almacen_producto_unidades_prod_um UNIQUE (producto_id, unidad_medida_id),
        CONSTRAINT CK_almacen_producto_unidades_factor CHECK (factor_conversion > 0),
        CONSTRAINT CK_almacen_producto_unidades_base_factor CHECK (es_unidad_base = 0 OR factor_conversion = 1),
        CONSTRAINT CK_almacen_producto_unidades_precios CHECK (
            (precio_compra_ref IS NULL OR precio_compra_ref >= 0) AND
            (precio_venta_ref IS NULL OR precio_venta_ref >= 0)
        ),
        CONSTRAINT FK_almacen_producto_unidades_almacen_productos
            FOREIGN KEY (producto_id) REFERENCES dbo.almacen_productos(id) ON DELETE CASCADE,
        CONSTRAINT FK_almacen_producto_unidades_sunat_unidades_medida
            FOREIGN KEY (unidad_medida_id) REFERENCES dbo.sunat_unidades_medida(id)
    );

    CREATE INDEX IX_almacen_producto_unidades_producto ON dbo.almacen_producto_unidades (producto_id, activo);
    CREATE INDEX IX_almacen_producto_unidades_um ON dbo.almacen_producto_unidades (unidad_medida_id);

    -- Garantía física en BD: máximo 1 unidad base, 1 unidad de compra predeterminada y 1 de venta predeterminada activas por producto
    CREATE UNIQUE INDEX UX_almacen_prod_um_base
        ON dbo.almacen_producto_unidades (producto_id)
        WHERE es_unidad_base = 1 AND activo = 1;

    CREATE UNIQUE INDEX UX_almacen_prod_um_compra
        ON dbo.almacen_producto_unidades (producto_id)
        WHERE es_unidad_compra = 1 AND activo = 1;

    CREATE UNIQUE INDEX UX_almacen_prod_um_venta
        ON dbo.almacen_producto_unidades (producto_id)
        WHERE es_unidad_venta = 1 AND activo = 1;

    CREATE UNIQUE INDEX UX_almacen_prod_um_barcode_pres
        ON dbo.almacen_producto_unidades (codigo_barras_presentacion)
        WHERE codigo_barras_presentacion IS NOT NULL AND activo = 1;
END
GO

-- ==============================================================================
-- 2. DATOS SEMILLA (CATÁLOGO SUNAT N.º 03, CATEGORÍAS, SECUENCIAS Y ROLES)
-- ==============================================================================

-- 2.1 Unidades de Medida SUNAT (Catálogo N.º 03 - UN/ECE rec 20)
;WITH SeedUnidades AS (
    SELECT 'NIU' AS codigo_sunat, N'UNIDAD (BIENES)'     AS nombre, 'UND'  AS abreviatura, CAST(0 AS BIT) AS permite_decimales UNION ALL
    SELECT 'BX',                  N'CAJA',                          'CAJ',                  0 UNION ALL
    SELECT 'PK',                  N'PAQUETE',                       'PAQ',                  0 UNION ALL
    SELECT 'DZN',                 N'DOCENA',                        'DOC',                  0 UNION ALL
    SELECT 'BG',                  N'BOLSA',                         'BOL',                  0 UNION ALL
    SELECT 'BO',                  N'BOTELLA',                       'BOT',                  0 UNION ALL
    SELECT 'CT',                  N'CARTÓN',                        'CRT',                  0 UNION ALL
    SELECT 'SET',                 N'JUEGO / KIT',                   'JGO',                  0 UNION ALL
    SELECT 'PR',                  N'PAR',                           'PAR',                  0 UNION ALL
    SELECT 'ROL',                 N'ROLLO',                         'RLL',                  0 UNION ALL
    SELECT 'BL',                  N'FARDO / BALA',                  'FRD',                  0 UNION ALL
    SELECT 'MIL',                 N'MILLAR',                        'MLL',                  0 UNION ALL
    SELECT 'PA',                  N'PAQUETE (EMPAQUE)',             'PQT',                  0 UNION ALL
    SELECT 'TUB',                 N'TUBO',                          'TUB',                  0 UNION ALL
    SELECT 'C62',                 N'PIEZA',                         'PZA',                  0 UNION ALL
    SELECT 'KGM',                 N'KILOGRAMO',                     'KG',                   1 UNION ALL
    SELECT 'GRM',                 N'GRAMO',                         'GR',                   1 UNION ALL
    SELECT 'LTR',                 N'LITRO',                         'LT',                   1 UNION ALL
    SELECT 'MLT',                 N'MILILITRO',                     'ML',                   1 UNION ALL
    SELECT 'GLL',                 N'GALÓN INGLÉS / US',             'GAL',                  1 UNION ALL
    SELECT 'MTR',                 N'METRO',                         'MT',                   1 UNION ALL
    SELECT 'CMT',                 N'CENTÍMETRO',                    'CM',                   1
)
INSERT INTO dbo.sunat_unidades_medida (codigo_sunat, nombre, abreviatura, permite_decimales)
SELECT s.codigo_sunat, s.nombre, s.abreviatura, s.permite_decimales
FROM SeedUnidades s
WHERE NOT EXISTS (
    SELECT 1 FROM dbo.sunat_unidades_medida t WHERE t.codigo_sunat = s.codigo_sunat
);
GO

-- 2.2 Categorías base de Almacén CIP
;WITH SeedCategorias AS (
    SELECT 'UTILES'        AS codigo, N'Útiles de Oficina'        AS nombre, N'Lapiceros, cuadernos, archivadores, grapas y suministros de escritorio' AS descripcion UNION ALL
    SELECT 'PAPELERIA',               N'Papelería e Impresión',              N'Papel bond, sobres, formatos impresos, tóner y tintas' UNION ALL
    SELECT 'LIMPIEZA',                N'Limpieza y Aseo',                    N'Insumos de limpieza, desinfección e higiene institucional' UNION ALL
    SELECT 'INFORMATICA',             N'Tecnología e Informática',           N'Periféricos, cables, accesorios de cómputo y almacenamiento' UNION ALL
    SELECT 'MERCHANDISING',           N'Material Institucional',             N'Pines, solaperas, diplomas, carpetas, polos y presentes CIP' UNION ALL
    SELECT 'MANTENIMIENTO',           N'Mantenimiento y Ferretería',         N'Repuestos menores, iluminación y suministros de infraestructura' UNION ALL
    SELECT 'GENERAL',                 N'General / Otros',                    N'Productos varios de uso administrativo o eventos'
)
INSERT INTO dbo.almacen_categorias (codigo, nombre, descripcion)
SELECT s.codigo, s.nombre, s.descripcion
FROM SeedCategorias s
WHERE NOT EXISTS (
    SELECT 1 FROM dbo.almacen_categorias t WHERE t.codigo = s.codigo
);
GO

-- 2.3 Secuencia inicial para generación automática de códigos de productos
IF NOT EXISTS (SELECT 1 FROM dbo.almacen_secuencias WHERE clave = 'PRODUCTO')
BEGIN
    INSERT INTO dbo.almacen_secuencias (clave, prefijo, ultimo_numero, longitud_correlativo)
    VALUES ('PRODUCTO', 'PRD', 0, 6);
END
GO

-- 2.4 Registro de permisos del módulo Almacén en tabla roles (si existe)
IF EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.roles') AND type = 'U')
BEGIN
    -- Asegurar que ADMINISTRADOR incluya "almacen"
    UPDATE dbo.roles
    SET modulos = REPLACE(modulos, ']', ',"almacen"]'),
        updated_at = GETDATE()
    WHERE id = 'ADMINISTRADOR'
      AND modulos NOT LIKE '%"almacen"%';

    -- Crear rol operativo específico de Almacén si no existe
    IF NOT EXISTS (SELECT 1 FROM dbo.roles WHERE id = 'ALMACENERO')
    BEGIN
        INSERT INTO dbo.roles (id, nombre, descripcion, modulos, activo)
        VALUES (
            'ALMACENERO',
            'Operador de Almacén',
            N'Gestión de productos, unidades de medida SUNAT, códigos de barras e impresión de etiquetas',
            '["dashboard","almacen","almacen/productos"]',
            1
        );
    END
END
GO

-- ==============================================================================
-- 3. FUNCIONES DE NEGOCIO (T-SQL)
-- ==============================================================================

-- 3.1 Calcular dígito verificador oficial GS1 EAN-13 (módulo 10, pesos 1 y 3)
CREATE OR ALTER FUNCTION dbo.fn_almacen_calcular_digito_ean13 (
    @codigo_base12 VARCHAR(12)
)
RETURNS CHAR(1)
AS
BEGIN
    IF @codigo_base12 IS NULL OR LEN(@codigo_base12) <> 12 OR @codigo_base12 LIKE '%[^0-9]%'
        RETURN NULL;

    DECLARE @i INT = 1;
    DECLARE @suma INT = 0;
    DECLARE @digito INT;

    WHILE @i <= 12
    BEGIN
        SET @digito = CAST(SUBSTRING(@codigo_base12, @i, 1) AS INT);
        IF (@i % 2) = 0
            SET @suma = @suma + (@digito * 3);
        ELSE
            SET @suma = @suma + @digito;
        SET @i = @i + 1;
    END

    RETURN CAST(((10 - (@suma % 10)) % 10) AS CHAR(1));
END
GO

-- 3.2 Factor de conversión directo entre dos unidades configuradas en un producto
CREATE OR ALTER FUNCTION dbo.fn_almacen_factor_conversion (
    @producto_id      INT,
    @unidad_origen_id INT,
    @unidad_destino_id INT
)
RETURNS DECIMAL(18,6)
AS
BEGIN
    DECLARE @factor_origen  DECIMAL(14,4);
    DECLARE @factor_destino DECIMAL(14,4);

    SELECT @factor_origen = factor_conversion
    FROM dbo.almacen_producto_unidades
    WHERE producto_id = @producto_id
      AND unidad_medida_id = @unidad_origen_id
      AND activo = 1;

    SELECT @factor_destino = factor_conversion
    FROM dbo.almacen_producto_unidades
    WHERE producto_id = @producto_id
      AND unidad_medida_id = @unidad_destino_id
      AND activo = 1;

    IF @factor_origen IS NULL OR @factor_destino IS NULL OR @factor_destino <= 0
        RETURN NULL;

    RETURN CAST(@factor_origen / @factor_destino AS DECIMAL(18,6));
END
GO

-- 3.3 Conversión de cantidad entre cualquier par de unidades de un producto (vía unidad base)
CREATE OR ALTER FUNCTION dbo.fn_almacen_convertir_unidades (
    @producto_id       INT,
    @cantidad          DECIMAL(14,4),
    @unidad_origen_id  INT,
    @unidad_destino_id INT
)
RETURNS DECIMAL(18,4)
AS
BEGIN
    IF @cantidad IS NULL OR @cantidad < 0
        RETURN NULL;

    DECLARE @factor_origen  DECIMAL(14,4);
    DECLARE @factor_destino DECIMAL(14,4);

    SELECT @factor_origen = factor_conversion
    FROM dbo.almacen_producto_unidades
    WHERE producto_id = @producto_id
      AND unidad_medida_id = @unidad_origen_id
      AND activo = 1;

    SELECT @factor_destino = factor_conversion
    FROM dbo.almacen_producto_unidades
    WHERE producto_id = @producto_id
      AND unidad_medida_id = @unidad_destino_id
      AND activo = 1;

    IF @factor_origen IS NULL OR @factor_destino IS NULL OR @factor_destino <= 0
        RETURN NULL;

    RETURN ROUND((CAST(@cantidad AS DECIMAL(18,6)) * @factor_origen) / @factor_destino, 4);
END
GO

-- 3.4 Inline TVF: Resumen consolidado de presentaciones de un producto
CREATE OR ALTER FUNCTION dbo.fn_almacen_resumen_unidades_producto (
    @producto_id INT
)
RETURNS TABLE
AS
RETURN (
    SELECT
        @producto_id AS producto_id,
        COUNT(1) AS total_unidades,
        MAX(CASE WHEN pu.es_unidad_compra = 1 THEN um.codigo_sunat END) AS unidad_compra_codigo,
        MAX(CASE WHEN pu.es_unidad_compra = 1 THEN um.abreviatura END)  AS unidad_compra_abreviatura,
        MAX(CASE WHEN pu.es_unidad_compra = 1 THEN um.nombre END)       AS unidad_compra_nombre,
        MAX(CASE WHEN pu.es_unidad_compra = 1 THEN pu.factor_conversion END) AS unidad_compra_factor,
        MAX(CASE WHEN pu.es_unidad_venta = 1  THEN um.codigo_sunat END) AS unidad_venta_codigo,
        MAX(CASE WHEN pu.es_unidad_venta = 1  THEN um.abreviatura END)  AS unidad_venta_abreviatura,
        MAX(CASE WHEN pu.es_unidad_venta = 1  THEN um.nombre END)       AS unidad_venta_nombre,
        MAX(CASE WHEN pu.es_unidad_venta = 1  THEN pu.factor_conversion END) AS unidad_venta_factor
    FROM dbo.almacen_producto_unidades pu
    INNER JOIN dbo.sunat_unidades_medida um ON um.id = pu.unidad_medida_id
    WHERE pu.producto_id = @producto_id
      AND pu.activo = 1
);
GO

-- ==============================================================================
-- 4. PROCEDIMIENTOS ALMACENADOS (LÓGICA TRANSACCIONAL BACKEND-FIRST)
-- ==============================================================================

-- 4.1 Generación atómica de código interno único y código de barras EAN-13 válido
CREATE OR ALTER PROCEDURE dbo.sp_almacen_generar_codigo_producto
    @clave             VARCHAR(30) = 'PRODUCTO',
    @codigo_out        VARCHAR(30) OUTPUT,
    @codigo_barras_out VARCHAR(50) OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @nuevo_numero INT;
    DECLARE @prefijo VARCHAR(10);
    DECLARE @longitud INT;
    DECLARE @base12 VARCHAR(12);
    DECLARE @digito CHAR(1);
    DECLARE @tran_propia BIT = 0;

    IF @@TRANCOUNT = 0
    BEGIN
        BEGIN TRANSACTION;
        SET @tran_propia = 1;
    END

    BEGIN TRY
        SELECT
            @nuevo_numero = ultimo_numero + 1,
            @prefijo = prefijo,
            @longitud = longitud_correlativo
        FROM dbo.almacen_secuencias WITH (UPDLOCK, HOLDLOCK)
        WHERE clave = @clave;

        IF @nuevo_numero IS NULL
        BEGIN
            INSERT INTO dbo.almacen_secuencias (clave, prefijo, ultimo_numero, longitud_correlativo)
            VALUES (@clave, 'PRD', 1, 6);
            SET @nuevo_numero = 1;
            SET @prefijo = 'PRD';
            SET @longitud = 6;
        END
        ELSE
        BEGIN
            UPDATE dbo.almacen_secuencias
            SET ultimo_numero = @nuevo_numero,
                updated_at = GETDATE()
            WHERE clave = @clave;
        END

        -- Código interno legible: ej. PRD-000001
        SET @codigo_out = @prefijo + '-' + RIGHT(REPLICATE('0', @longitud) + CAST(@nuevo_numero AS VARCHAR(12)), @longitud);

        -- Código de barras EAN-13 estándar GS1 uso interno (prefijo 200 + 9 dígitos correlativos + dígito verificador)
        SET @base12 = '200' + RIGHT('000000000' + CAST(@nuevo_numero AS VARCHAR(12)), 9);
        SET @digito = dbo.fn_almacen_calcular_digito_ean13(@base12);
        SET @codigo_barras_out = @base12 + @digito;

        IF @tran_propia = 1
            COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF @tran_propia = 1 AND XACT_STATE() <> 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END
GO

-- 4.2 Obtener detalle completo de un producto (producto + presentaciones JSON en un solo viaje)
CREATE OR ALTER PROCEDURE dbo.sp_almacen_obtener_producto_detalle
    @producto_id INT
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
        p.id,
        p.codigo,
        p.codigo_barras,
        p.nombre,
        p.descripcion,
        p.categoria_id,
        c.codigo AS categoria_codigo,
        c.nombre AS categoria_nombre,
        p.unidad_base_id,
        ub.codigo_sunat AS unidad_base_codigo,
        ub.nombre AS unidad_base_nombre,
        ub.abreviatura AS unidad_base_abreviatura,
        ub.permite_decimales AS unidad_base_permite_decimales,
        p.stock_minimo,
        p.activo,
        p.motivo_baja,
        p.fecha_baja,
        CAST(p.dado_de_baja_por AS NVARCHAR(36)) AS dado_de_baja_por,
        CAST(p.creado_por AS NVARCHAR(36)) AS creado_por,
        CAST(p.actualizado_por AS NVARCHAR(36)) AS actualizado_por,
        p.created_at,
        p.updated_at,
        ISNULL((
            SELECT
                pu.id,
                pu.unidad_medida_id AS unidadMedidaId,
                um.codigo_sunat AS codigoSunat,
                um.nombre AS unidadNombre,
                um.abreviatura AS unidadAbreviatura,
                um.permite_decimales AS permiteDecimales,
                pu.factor_conversion AS factorConversion,
                pu.es_unidad_base AS esUnidadBase,
                pu.es_unidad_compra AS esUnidadCompra,
                pu.es_unidad_venta AS esUnidadVenta,
                pu.precio_compra_ref AS precioCompraRef,
                pu.precio_venta_ref AS precioVentaRef,
                pu.codigo_barras_presentacion AS codigoBarrasPresentacion,
                pu.activo
            FROM dbo.almacen_producto_unidades pu
            INNER JOIN dbo.sunat_unidades_medida um ON um.id = pu.unidad_medida_id
            WHERE pu.producto_id = p.id
              AND pu.activo = 1
            ORDER BY pu.es_unidad_base DESC, pu.factor_conversion ASC, um.nombre ASC
            FOR JSON PATH
        ), '[]') AS unidades_json
    FROM dbo.almacen_productos p
    INNER JOIN dbo.almacen_categorias c ON c.id = p.categoria_id
    INNER JOIN dbo.sunat_unidades_medida ub ON ub.id = p.unidad_base_id
    WHERE p.id = @producto_id;
END
GO

-- 4.3 Registrar producto con generación automática de código, EAN-13 y múltiples unidades SUNAT
CREATE OR ALTER PROCEDURE dbo.sp_almacen_registrar_producto
    @nombre          NVARCHAR(200),
    @descripcion     NVARCHAR(1000) = NULL,
    @categoria_id    INT,
    @unidad_base_id  INT,
    @stock_minimo    DECIMAL(14,4) = 0,
    @unidades_json   NVARCHAR(MAX) = NULL,
    @usuario_id      NVARCHAR(36) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    SET @nombre = LTRIM(RTRIM(ISNULL(@nombre, '')));
    SET @descripcion = NULLIF(LTRIM(RTRIM(ISNULL(@descripcion, ''))), '');

    IF LEN(@nombre) < 2
        THROW 51001, N'El nombre del producto es obligatorio y debe tener al menos 2 caracteres.', 1;

    IF @stock_minimo < 0
        THROW 51002, N'El stock mínimo no puede ser negativo.', 1;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_categorias WHERE id = @categoria_id AND activo = 1)
        THROW 51003, N'La categoría seleccionada no existe o se encuentra inactiva.', 1;

    IF NOT EXISTS (SELECT 1 FROM dbo.sunat_unidades_medida WHERE id = @unidad_base_id AND activo = 1)
        THROW 51004, N'La unidad de medida base SUNAT seleccionada no existe o se encuentra inactiva.', 1;

    DECLARE @usuario_uid UNIQUEIDENTIFIER = TRY_CONVERT(UNIQUEIDENTIFIER, @usuario_id);
    IF @usuario_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE id = @usuario_uid)
        SET @usuario_uid = NULL;

    -- Parsear unidades adicionales desde JSON a tabla temporal validada
    DECLARE @unidades TABLE (
        unidad_medida_id            INT           NOT NULL,
        factor_conversion           DECIMAL(14,4) NOT NULL,
        es_unidad_base              BIT           NOT NULL,
        es_unidad_compra            BIT           NOT NULL,
        es_unidad_venta             BIT           NOT NULL,
        precio_compra_ref           DECIMAL(12,2) NULL,
        precio_venta_ref            DECIMAL(12,2) NULL,
        codigo_barras_presentacion  VARCHAR(50)   NULL
    );

    IF @unidades_json IS NOT NULL AND LTRIM(RTRIM(@unidades_json)) <> ''
    BEGIN
        IF ISJSON(@unidades_json) <> 1
            THROW 51005, N'El formato JSON de unidades de medida no es válido.', 1;

        INSERT INTO @unidades (
            unidad_medida_id, factor_conversion, es_unidad_base,
            es_unidad_compra, es_unidad_venta, precio_compra_ref,
            precio_venta_ref, codigo_barras_presentacion
        )
        SELECT
            j.unidadMedidaId,
            CASE WHEN j.unidadMedidaId = @unidad_base_id THEN 1 ELSE j.factorConversion END,
            CASE WHEN j.unidadMedidaId = @unidad_base_id THEN 1 ELSE 0 END,
            ISNULL(j.esUnidadCompra, 0),
            ISNULL(j.esUnidadVenta, 0),
            j.precioCompraRef,
            j.precioVentaRef,
            NULLIF(LTRIM(RTRIM(j.codigoBarrasPresentacion)), '')
        FROM OPENJSON(@unidades_json)
        WITH (
            unidadMedidaId            INT           '$.unidadMedidaId',
            factorConversion          DECIMAL(14,4) '$.factorConversion',
            esUnidadCompra            BIT           '$.esUnidadCompra',
            esUnidadVenta             BIT           '$.esUnidadVenta',
            precioCompraRef           DECIMAL(12,2) '$.precioCompraRef',
            precioVentaRef            DECIMAL(12,2) '$.precioVentaRef',
            codigoBarrasPresentacion  VARCHAR(50)   '$.codigoBarrasPresentacion'
        ) j;
    END

    -- Garantizar siempre que la unidad base esté presente con factor = 1
    IF NOT EXISTS (SELECT 1 FROM @unidades WHERE unidad_medida_id = @unidad_base_id)
    BEGIN
        INSERT INTO @unidades (
            unidad_medida_id, factor_conversion, es_unidad_base,
            es_unidad_compra, es_unidad_venta
        )
        VALUES (@unidad_base_id, 1, 1, 0, 0);
    END

    -- Validaciones de integridad de presentaciones
    IF EXISTS (SELECT unidad_medida_id FROM @unidades GROUP BY unidad_medida_id HAVING COUNT(1) > 1)
        THROW 51006, N'No puede asignar la misma unidad de medida SUNAT más de una vez al mismo producto.', 1;

    IF EXISTS (
        SELECT 1 FROM @unidades u
        LEFT JOIN dbo.sunat_unidades_medida s ON s.id = u.unidad_medida_id AND s.activo = 1
        WHERE s.id IS NULL
    )
        THROW 51007, N'Una o más unidades de medida SUNAT asignadas no existen o están inactivas.', 1;

    IF EXISTS (SELECT 1 FROM @unidades WHERE factor_conversion IS NULL OR factor_conversion <= 0)
        THROW 51008, N'Todos los factores de conversión deben ser mayores a cero.', 1;

    IF EXISTS (SELECT 1 FROM @unidades WHERE (precio_compra_ref IS NOT NULL AND precio_compra_ref < 0) OR (precio_venta_ref IS NOT NULL AND precio_venta_ref < 0))
        THROW 51009, N'Los precios referenciales no pueden ser negativos.', 1;

    IF (SELECT COUNT(1) FROM @unidades WHERE es_unidad_compra = 1) > 1
        THROW 51010, N'Solo puede definir una unidad de medida predeterminada de compra/recepción.', 1;

    IF (SELECT COUNT(1) FROM @unidades WHERE es_unidad_venta = 1) > 1
        THROW 51011, N'Solo puede definir una unidad de medida predeterminada de venta/despacho.', 1;

    -- Si no se indicó explícitamente unidad de compra o venta, la unidad base asume ese rol por defecto
    IF NOT EXISTS (SELECT 1 FROM @unidades WHERE es_unidad_compra = 1)
        UPDATE @unidades SET es_unidad_compra = 1 WHERE es_unidad_base = 1;

    IF NOT EXISTS (SELECT 1 FROM @unidades WHERE es_unidad_venta = 1)
        UPDATE @unidades SET es_unidad_venta = 1 WHERE es_unidad_base = 1;

    DECLARE @codigo VARCHAR(30);
    DECLARE @codigo_barras VARCHAR(50);
    DECLARE @producto_id INT;

    BEGIN TRANSACTION;
    BEGIN TRY
        EXEC dbo.sp_almacen_generar_codigo_producto
            @clave = 'PRODUCTO',
            @codigo_out = @codigo OUTPUT,
            @codigo_barras_out = @codigo_barras OUTPUT;

        INSERT INTO dbo.almacen_productos (
            codigo, codigo_barras, nombre, descripcion,
            categoria_id, unidad_base_id, stock_minimo,
            activo, creado_por, actualizado_por
        )
        VALUES (
            @codigo, @codigo_barras, @nombre, @descripcion,
            @categoria_id, @unidad_base_id, @stock_minimo,
            1, @usuario_uid, @usuario_uid
        );

        SET @producto_id = SCOPE_IDENTITY();

        INSERT INTO dbo.almacen_producto_unidades (
            producto_id, unidad_medida_id, factor_conversion,
            es_unidad_base, es_unidad_compra, es_unidad_venta,
            precio_compra_ref, precio_venta_ref, codigo_barras_presentacion, activo
        )
        SELECT
            @producto_id, unidad_medida_id, factor_conversion,
            es_unidad_base, es_unidad_compra, es_unidad_venta,
            precio_compra_ref, precio_venta_ref, codigo_barras_presentacion, 1
        FROM @unidades;

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF XACT_STATE() <> 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH

    EXEC dbo.sp_almacen_obtener_producto_detalle @producto_id = @producto_id;
END
GO

-- 4.4 Actualizar producto y sincronizar sus unidades de medida y conversiones
CREATE OR ALTER PROCEDURE dbo.sp_almacen_actualizar_producto
    @producto_id     INT,
    @nombre          NVARCHAR(200),
    @descripcion     NVARCHAR(1000) = NULL,
    @categoria_id    INT,
    @unidad_base_id  INT,
    @stock_minimo    DECIMAL(14,4) = 0,
    @unidades_json   NVARCHAR(MAX) = NULL,
    @usuario_id      NVARCHAR(36) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_productos WHERE id = @producto_id)
        THROW 51020, N'El producto solicitado no existe.', 1;

    IF EXISTS (SELECT 1 FROM dbo.almacen_productos WHERE id = @producto_id AND activo = 0)
        THROW 51021, N'No se puede editar un producto dado de baja. Reactívelo primero si corresponde.', 1;

    SET @nombre = LTRIM(RTRIM(ISNULL(@nombre, '')));
    SET @descripcion = NULLIF(LTRIM(RTRIM(ISNULL(@descripcion, ''))), '');

    IF LEN(@nombre) < 2
        THROW 51001, N'El nombre del producto es obligatorio y debe tener al menos 2 caracteres.', 1;

    IF @stock_minimo < 0
        THROW 51002, N'El stock mínimo no puede ser negativo.', 1;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_categorias WHERE id = @categoria_id AND activo = 1)
        THROW 51003, N'La categoría seleccionada no existe o se encuentra inactiva.', 1;

    IF NOT EXISTS (SELECT 1 FROM dbo.sunat_unidades_medida WHERE id = @unidad_base_id AND activo = 1)
        THROW 51004, N'La unidad de medida base SUNAT seleccionada no existe o se encuentra inactiva.', 1;

    DECLARE @usuario_uid UNIQUEIDENTIFIER = TRY_CONVERT(UNIQUEIDENTIFIER, @usuario_id);
    IF @usuario_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE id = @usuario_uid)
        SET @usuario_uid = NULL;

    DECLARE @unidades TABLE (
        unidad_medida_id            INT           NOT NULL,
        factor_conversion           DECIMAL(14,4) NOT NULL,
        es_unidad_base              BIT           NOT NULL,
        es_unidad_compra            BIT           NOT NULL,
        es_unidad_venta             BIT           NOT NULL,
        precio_compra_ref           DECIMAL(12,2) NULL,
        precio_venta_ref            DECIMAL(12,2) NULL,
        codigo_barras_presentacion  VARCHAR(50)   NULL
    );

    IF @unidades_json IS NOT NULL AND LTRIM(RTRIM(@unidades_json)) <> ''
    BEGIN
        IF ISJSON(@unidades_json) <> 1
            THROW 51005, N'El formato JSON de unidades de medida no es válido.', 1;

        INSERT INTO @unidades (
            unidad_medida_id, factor_conversion, es_unidad_base,
            es_unidad_compra, es_unidad_venta, precio_compra_ref,
            precio_venta_ref, codigo_barras_presentacion
        )
        SELECT
            j.unidadMedidaId,
            CASE WHEN j.unidadMedidaId = @unidad_base_id THEN 1 ELSE j.factorConversion END,
            CASE WHEN j.unidadMedidaId = @unidad_base_id THEN 1 ELSE 0 END,
            ISNULL(j.esUnidadCompra, 0),
            ISNULL(j.esUnidadVenta, 0),
            j.precioCompraRef,
            j.precioVentaRef,
            NULLIF(LTRIM(RTRIM(j.codigoBarrasPresentacion)), '')
        FROM OPENJSON(@unidades_json)
        WITH (
            unidadMedidaId            INT           '$.unidadMedidaId',
            factorConversion          DECIMAL(14,4) '$.factorConversion',
            esUnidadCompra            BIT           '$.esUnidadCompra',
            esUnidadVenta             BIT           '$.esUnidadVenta',
            precioCompraRef           DECIMAL(12,2) '$.precioCompraRef',
            precioVentaRef            DECIMAL(12,2) '$.precioVentaRef',
            codigoBarrasPresentacion  VARCHAR(50)   '$.codigoBarrasPresentacion'
        ) j;
    END

    IF NOT EXISTS (SELECT 1 FROM @unidades WHERE unidad_medida_id = @unidad_base_id)
    BEGIN
        INSERT INTO @unidades (
            unidad_medida_id, factor_conversion, es_unidad_base,
            es_unidad_compra, es_unidad_venta
        )
        VALUES (@unidad_base_id, 1, 1, 0, 0);
    END

    IF EXISTS (SELECT unidad_medida_id FROM @unidades GROUP BY unidad_medida_id HAVING COUNT(1) > 1)
        THROW 51006, N'No puede asignar la misma unidad de medida SUNAT más de una vez al mismo producto.', 1;

    IF EXISTS (
        SELECT 1 FROM @unidades u
        LEFT JOIN dbo.sunat_unidades_medida s ON s.id = u.unidad_medida_id AND s.activo = 1
        WHERE s.id IS NULL
    )
        THROW 51007, N'Una o más unidades de medida SUNAT asignadas no existen o están inactivas.', 1;

    IF EXISTS (SELECT 1 FROM @unidades WHERE factor_conversion IS NULL OR factor_conversion <= 0)
        THROW 51008, N'Todos los factores de conversión deben ser mayores a cero.', 1;

    IF EXISTS (SELECT 1 FROM @unidades WHERE (precio_compra_ref IS NOT NULL AND precio_compra_ref < 0) OR (precio_venta_ref IS NOT NULL AND precio_venta_ref < 0))
        THROW 51009, N'Los precios referenciales no pueden ser negativos.', 1;

    IF (SELECT COUNT(1) FROM @unidades WHERE es_unidad_compra = 1) > 1
        THROW 51010, N'Solo puede definir una unidad de medida predeterminada de compra/recepción.', 1;

    IF (SELECT COUNT(1) FROM @unidades WHERE es_unidad_venta = 1) > 1
        THROW 51011, N'Solo puede definir una unidad de medida predeterminada de venta/despacho.', 1;

    IF NOT EXISTS (SELECT 1 FROM @unidades WHERE es_unidad_compra = 1)
        UPDATE @unidades SET es_unidad_compra = 1 WHERE es_unidad_base = 1;

    IF NOT EXISTS (SELECT 1 FROM @unidades WHERE es_unidad_venta = 1)
        UPDATE @unidades SET es_unidad_venta = 1 WHERE es_unidad_base = 1;

    BEGIN TRANSACTION;
    BEGIN TRY
        UPDATE dbo.almacen_productos
        SET nombre = @nombre,
            descripcion = @descripcion,
            categoria_id = @categoria_id,
            unidad_base_id = @unidad_base_id,
            stock_minimo = @stock_minimo,
            actualizado_por = @usuario_uid,
            updated_at = GETDATE()
        WHERE id = @producto_id;

        -- Limpiar banderas exclusivas temporalmente para evitar conflictos en índices filtrados únicos durante el MERGE
        UPDATE dbo.almacen_producto_unidades
        SET es_unidad_base = 0,
            es_unidad_compra = 0,
            es_unidad_venta = 0,
            activo = 0,
            updated_at = GETDATE()
        WHERE producto_id = @producto_id;

        -- Actualizar existentes que siguen presentes
        UPDATE pu
        SET pu.factor_conversion = u.factor_conversion,
            pu.es_unidad_base = u.es_unidad_base,
            pu.es_unidad_compra = u.es_unidad_compra,
            pu.es_unidad_venta = u.es_unidad_venta,
            pu.precio_compra_ref = u.precio_compra_ref,
            pu.precio_venta_ref = u.precio_venta_ref,
            pu.codigo_barras_presentacion = u.codigo_barras_presentacion,
            pu.activo = 1,
            pu.updated_at = GETDATE()
        FROM dbo.almacen_producto_unidades pu
        INNER JOIN @unidades u ON u.unidad_medida_id = pu.unidad_medida_id
        WHERE pu.producto_id = @producto_id;

        -- Insertar nuevas presentaciones
        INSERT INTO dbo.almacen_producto_unidades (
            producto_id, unidad_medida_id, factor_conversion,
            es_unidad_base, es_unidad_compra, es_unidad_venta,
            precio_compra_ref, precio_venta_ref, codigo_barras_presentacion, activo
        )
        SELECT
            @producto_id, u.unidad_medida_id, u.factor_conversion,
            u.es_unidad_base, u.es_unidad_compra, u.es_unidad_venta,
            u.precio_compra_ref, u.precio_venta_ref, u.codigo_barras_presentacion, 1
        FROM @unidades u
        WHERE NOT EXISTS (
            SELECT 1 FROM dbo.almacen_producto_unidades pu
            WHERE pu.producto_id = @producto_id
              AND pu.unidad_medida_id = u.unidad_medida_id
        );

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF XACT_STATE() <> 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH

    EXEC dbo.sp_almacen_obtener_producto_detalle @producto_id = @producto_id;
END
GO

-- 4.5 Dar de baja lógica a un producto (conserva trazabilidad histórica)
CREATE OR ALTER PROCEDURE dbo.sp_almacen_dar_baja_producto
    @producto_id INT,
    @motivo_baja NVARCHAR(500),
    @usuario_id  NVARCHAR(36) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    SET @motivo_baja = LTRIM(RTRIM(ISNULL(@motivo_baja, '')));

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_productos WHERE id = @producto_id)
        THROW 51020, N'El producto solicitado no existe.', 1;

    IF EXISTS (SELECT 1 FROM dbo.almacen_productos WHERE id = @producto_id AND activo = 0)
        THROW 51022, N'El producto ya se encuentra dado de baja.', 1;

    IF LEN(@motivo_baja) < 5
        THROW 51023, N'Debe especificar un motivo de baja de al menos 5 caracteres.', 1;

    DECLARE @usuario_uid UNIQUEIDENTIFIER = TRY_CONVERT(UNIQUEIDENTIFIER, @usuario_id);
    IF @usuario_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE id = @usuario_uid)
        SET @usuario_uid = NULL;

    UPDATE dbo.almacen_productos
    SET activo = 0,
        motivo_baja = @motivo_baja,
        fecha_baja = GETDATE(),
        dado_de_baja_por = @usuario_uid,
        actualizado_por = @usuario_uid,
        updated_at = GETDATE()
    WHERE id = @producto_id;

    EXEC dbo.sp_almacen_obtener_producto_detalle @producto_id = @producto_id;
END
GO

-- 4.6 Reactivar producto dado de baja
CREATE OR ALTER PROCEDURE dbo.sp_almacen_reactivar_producto
    @producto_id INT,
    @usuario_id  NVARCHAR(36) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_productos WHERE id = @producto_id)
        THROW 51020, N'El producto solicitado no existe.', 1;

    IF EXISTS (SELECT 1 FROM dbo.almacen_productos WHERE id = @producto_id AND activo = 1)
        THROW 51024, N'El producto ya se encuentra activo.', 1;

    DECLARE @usuario_uid UNIQUEIDENTIFIER = TRY_CONVERT(UNIQUEIDENTIFIER, @usuario_id);
    IF @usuario_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE id = @usuario_uid)
        SET @usuario_uid = NULL;

    UPDATE dbo.almacen_productos
    SET activo = 1,
        motivo_baja = NULL,
        fecha_baja = NULL,
        dado_de_baja_por = NULL,
        actualizado_por = @usuario_id,
        updated_at = GETDATE()
    WHERE id = @producto_id;

    EXEC dbo.sp_almacen_obtener_producto_detalle @producto_id = @producto_id;
END
GO

-- 4.7 Listado paginado server-side (1 sola consulta optimizada, cero N+1)
CREATE OR ALTER PROCEDURE dbo.sp_almacen_listar_productos
    @search        NVARCHAR(200) = NULL,
    @categoria_id  INT = NULL,
    @estado        VARCHAR(20) = 'ACTIVO', -- ACTIVO | INACTIVO | TODOS
    @page          INT = 1,
    @limit         INT = 10,
    @sort_by       VARCHAR(30) = 'created_at',
    @sort_dir      VARCHAR(4) = 'DESC'
AS
BEGIN
    SET NOCOUNT ON;

    IF @page IS NULL OR @page < 1 SET @page = 1;
    IF @limit IS NULL OR @limit < 1 SET @limit = 10;
    IF @limit > 100 SET @limit = 100;

    SET @search = NULLIF(LTRIM(RTRIM(ISNULL(@search, ''))), '');
    SET @estado = UPPER(LTRIM(RTRIM(ISNULL(@estado, 'ACTIVO'))));
    SET @sort_by = LOWER(ISNULL(@sort_by, 'created_at'));
    SET @sort_dir = UPPER(ISNULL(@sort_dir, 'DESC'));

    DECLARE @offset INT = (@page - 1) * @limit;

    SELECT
        p.id,
        p.codigo,
        p.codigo_barras,
        p.nombre,
        p.descripcion,
        p.categoria_id,
        c.codigo AS categoria_codigo,
        c.nombre AS categoria_nombre,
        p.unidad_base_id,
        ub.codigo_sunat AS unidad_base_codigo,
        ub.nombre AS unidad_base_nombre,
        ub.abreviatura AS unidad_base_abreviatura,
        p.stock_minimo,
        p.activo,
        p.motivo_baja,
        p.fecha_baja,
        p.created_at,
        p.updated_at,
        ISNULL(ru.total_unidades, 1) AS total_unidades,
        ru.unidad_compra_codigo,
        ru.unidad_compra_abreviatura,
        ru.unidad_compra_nombre,
        ru.unidad_compra_factor,
        ru.unidad_venta_codigo,
        ru.unidad_venta_abreviatura,
        ru.unidad_venta_nombre,
        ru.unidad_venta_factor,
        COUNT(1) OVER() AS total_registros
    FROM dbo.almacen_productos p
    INNER JOIN dbo.almacen_categorias c ON c.id = p.categoria_id
    INNER JOIN dbo.sunat_unidades_medida ub ON ub.id = p.unidad_base_id
    OUTER APPLY dbo.fn_almacen_resumen_unidades_producto(p.id) ru
    WHERE (@categoria_id IS NULL OR p.categoria_id = @categoria_id)
      AND (
            @estado = 'TODOS'
            OR (@estado = 'ACTIVO' AND p.activo = 1)
            OR (@estado = 'INACTIVO' AND p.activo = 0)
          )
      AND (
            @search IS NULL
            OR p.codigo LIKE '%' + @search + '%'
            OR p.codigo_barras LIKE '%' + @search + '%'
            OR p.nombre LIKE '%' + @search + '%'
            OR c.nombre LIKE '%' + @search + '%'
          )
    ORDER BY
        CASE WHEN @sort_by = 'codigo'    AND @sort_dir = 'ASC'  THEN p.codigo END ASC,
        CASE WHEN @sort_by = 'codigo'    AND @sort_dir = 'DESC' THEN p.codigo END DESC,
        CASE WHEN @sort_by = 'nombre'    AND @sort_dir = 'ASC'  THEN p.nombre END ASC,
        CASE WHEN @sort_by = 'nombre'    AND @sort_dir = 'DESC' THEN p.nombre END DESC,
        CASE WHEN @sort_by = 'categoria' AND @sort_dir = 'ASC'  THEN c.nombre END ASC,
        CASE WHEN @sort_by = 'categoria' AND @sort_dir = 'DESC' THEN c.nombre END DESC,
        CASE WHEN @sort_by = 'activo'    AND @sort_dir = 'ASC'  THEN p.activo END ASC,
        CASE WHEN @sort_by = 'activo'    AND @sort_dir = 'DESC' THEN p.activo END DESC,
        CASE WHEN @sort_by NOT IN ('codigo','nombre','categoria','activo') AND @sort_dir = 'ASC' THEN p.created_at END ASC,
        CASE WHEN @sort_by NOT IN ('codigo','nombre','categoria','activo') AND @sort_dir = 'DESC' THEN p.created_at END DESC,
        p.id DESC
    OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;
END
GO

-- 4.8 Conversión de cantidades entre unidades de un producto (validado en servidor)
CREATE OR ALTER PROCEDURE dbo.sp_almacen_convertir_cantidad
    @producto_id       INT,
    @cantidad          DECIMAL(14,4),
    @unidad_origen_id  INT,
    @unidad_destino_id INT
AS
BEGIN
    SET NOCOUNT ON;

    IF @cantidad IS NULL OR @cantidad <= 0
        THROW 51030, N'La cantidad a convertir debe ser mayor a cero.', 1;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_productos WHERE id = @producto_id)
        THROW 51020, N'El producto solicitado no existe.', 1;

    DECLARE @factor_origen  DECIMAL(14,4);
    DECLARE @factor_destino DECIMAL(14,4);
    DECLARE @cantidad_base  DECIMAL(18,4);
    DECLARE @cantidad_dest  DECIMAL(18,4);
    DECLARE @factor_directo DECIMAL(18,6);

    SELECT @factor_origen = factor_conversion
    FROM dbo.almacen_producto_unidades
    WHERE producto_id = @producto_id AND unidad_medida_id = @unidad_origen_id AND activo = 1;

    IF @factor_origen IS NULL
        THROW 51031, N'La unidad de medida de origen no está configurada para este producto.', 1;

    SELECT @factor_destino = factor_conversion
    FROM dbo.almacen_producto_unidades
    WHERE producto_id = @producto_id AND unidad_medida_id = @unidad_destino_id AND activo = 1;

    IF @factor_destino IS NULL
        THROW 51032, N'La unidad de medida de destino no está configurada para este producto.', 1;

    SET @cantidad_base  = ROUND(CAST(@cantidad AS DECIMAL(18,6)) * @factor_origen, 4);
    SET @cantidad_dest  = dbo.fn_almacen_convertir_unidades(@producto_id, @cantidad, @unidad_origen_id, @unidad_destino_id);
    SET @factor_directo = dbo.fn_almacen_factor_conversion(@producto_id, @unidad_origen_id, @unidad_destino_id);

    SELECT
        p.id AS producto_id,
        p.codigo AS producto_codigo,
        p.nombre AS producto_nombre,
        @cantidad AS cantidad_origen,
        uo.id AS unidad_origen_id,
        uo.codigo_sunat AS unidad_origen_codigo,
        uo.nombre AS unidad_origen_nombre,
        uo.abreviatura AS unidad_origen_abreviatura,
        @cantidad_base AS cantidad_unidad_base,
        ub.codigo_sunat AS unidad_base_codigo,
        ub.abreviatura AS unidad_base_abreviatura,
        @cantidad_dest AS cantidad_destino,
        ud.id AS unidad_destino_id,
        ud.codigo_sunat AS unidad_destino_codigo,
        ud.nombre AS unidad_destino_nombre,
        ud.abreviatura AS unidad_destino_abreviatura,
        @factor_directo AS factor_conversion_aplicado
    FROM dbo.almacen_productos p
    INNER JOIN dbo.sunat_unidades_medida ub ON ub.id = p.unidad_base_id
    INNER JOIN dbo.sunat_unidades_medida uo ON uo.id = @unidad_origen_id
    INNER JOIN dbo.sunat_unidades_medida ud ON ud.id = @unidad_destino_id
    WHERE p.id = @producto_id;
END
GO

-- 4.9 Catálogos unificados en un solo viaje (minimiza solicitudes HTTP del frontend)
CREATE OR ALTER PROCEDURE dbo.sp_almacen_listar_catalogos
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
        ISNULL((
            SELECT
                id,
                codigo_sunat AS codigoSunat,
                nombre,
                abreviatura,
                permite_decimales AS permiteDecimales
            FROM dbo.sunat_unidades_medida
            WHERE activo = 1
            ORDER BY
                CASE codigo_sunat
                    WHEN 'NIU' THEN 1
                    WHEN 'PK'  THEN 2
                    WHEN 'BX'  THEN 3
                    WHEN 'DZN' THEN 4
                    WHEN 'BG'  THEN 5
                    ELSE 99
                END,
                nombre ASC
            FOR JSON PATH
        ), '[]') AS unidades_json,
        ISNULL((
            SELECT
                id,
                codigo,
                nombre,
                descripcion
            FROM dbo.almacen_categorias
            WHERE activo = 1
            ORDER BY nombre ASC
            FOR JSON PATH
        ), '[]') AS categorias_json;
END
GO

PRINT 'Migración 037_almacen_productos aplicada correctamente en DBCIPBeneficios.';
GO
