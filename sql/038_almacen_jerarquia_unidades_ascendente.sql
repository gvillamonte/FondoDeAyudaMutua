-- ==============================================================================
-- MIGRACIÓN 038: Regla Obligatoria de Unidad Mínima y Conversiones Ascendentes
-- Base de datos: DBCIPBeneficios (SQL Server)
-- Reglas reforzadas a nivel físico de BD y en Stored Procedures / Funciones:
--   1. Todo producto DEBE registrarse en su unidad más pequeña (nivel_jerarquia = 1, es_unidad_minima = 1).
--   2. Salidas/ventas ÚNICAMENTE en la unidad mínima (CHECK es_unidad_venta = 0 OR es_unidad_base = 1).
--   3. Conversiones estrictamente ascendentes y secuenciales sin saltar niveles:
--      Nivel 1 (Unidad) -> Nivel 2 (Paquete = X Unidades) -> Nivel 3 (Caja = Y Paquetes) -> Nivel 4 (Cartón/Fardo = Z Cajas).
--   4. Integridad de cadena: no se permite saltar niveles ni eliminar niveles intermedios con dependientes.
--   5. Conversión automática desde cualquier unidad mayor (compra/recepción) hacia la unidad mínima.
-- Idempotente: puede re-ejecutarse múltiples veces sin error.
-- ==============================================================================

USE DBCIPBeneficios;
GO

SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

-- ==============================================================================
-- 1. EXTENSIÓN NORMALIZADA DE CATÁLOGO SUNAT (FAMILIA Y NIVEL JERÁRQUICO)
-- ==============================================================================

IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'sunat_unidades_medida' AND COLUMN_NAME = 'familia')
BEGIN
    ALTER TABLE dbo.sunat_unidades_medida ADD
        familia           VARCHAR(20) NOT NULL CONSTRAINT DF_sunat_um_familia DEFAULT ('CONTEO'),
        nivel_jerarquia   INT         NOT NULL CONSTRAINT DF_sunat_um_nivel DEFAULT (1),
        es_unidad_minima  BIT         NOT NULL CONSTRAINT DF_sunat_um_minima DEFAULT (0);
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_sunat_unidades_medida_nivel')
BEGIN
    ALTER TABLE dbo.sunat_unidades_medida ADD
        CONSTRAINT CK_sunat_unidades_medida_nivel CHECK (nivel_jerarquia BETWEEN 1 AND 5),
        CONSTRAINT CK_sunat_unidades_medida_familia CHECK (familia IN ('CONTEO', 'MASA', 'VOLUMEN', 'LONGITUD')),
        CONSTRAINT CK_sunat_unidades_medida_minima_nivel CHECK (es_unidad_minima = 0 OR nivel_jerarquia = 1);
END
GO

-- Agregar Tonelada (TNE) y Kilómetro (KMT) para completar escaleras de MASA y LONGITUD
IF NOT EXISTS (SELECT 1 FROM dbo.sunat_unidades_medida WHERE codigo_sunat = 'TNE')
    INSERT INTO dbo.sunat_unidades_medida (codigo_sunat, nombre, abreviatura, permite_decimales, familia, nivel_jerarquia, es_unidad_minima)
    VALUES ('TNE', N'TONELADA (MÉTRICA)', 'TON', 1, 'MASA', 3, 0);

IF NOT EXISTS (SELECT 1 FROM dbo.sunat_unidades_medida WHERE codigo_sunat = 'KMT')
    INSERT INTO dbo.sunat_unidades_medida (codigo_sunat, nombre, abreviatura, permite_decimales, familia, nivel_jerarquia, es_unidad_minima)
    VALUES ('KMT', N'KILÓMETRO', 'KM', 1, 'LONGITUD', 3, 0);
GO

-- Clasificación jerárquica oficial SUNAT por familia y nivel (1 = unidad más pequeña)
-- FAMILIA CONTEO:
--   Nivel 1 (Mínima): NIU (Unidad), C62 (Pieza), PR (Par), BO (Botella), TUB (Tubo)
--   Nivel 2 (Empaque primario): PK (Paquete), PA (Empaque), BG (Bolsa), DZN (Docena), SET (Juego/Kit)
--   Nivel 3 (Empaque secundario): BX (Caja), ROL (Rollo)
--   Nivel 4 (Empaque terciario / mayorista): CT (Cartón), BL (Fardo/Bala), MIL (Millar)
UPDATE dbo.sunat_unidades_medida SET familia = 'CONTEO', nivel_jerarquia = 1, es_unidad_minima = 1 WHERE codigo_sunat IN ('NIU', 'C62', 'PR', 'BO', 'TUB');
UPDATE dbo.sunat_unidades_medida SET familia = 'CONTEO', nivel_jerarquia = 2, es_unidad_minima = 0 WHERE codigo_sunat IN ('PK', 'PA', 'BG', 'DZN', 'SET');
UPDATE dbo.sunat_unidades_medida SET familia = 'CONTEO', nivel_jerarquia = 3, es_unidad_minima = 0 WHERE codigo_sunat IN ('BX', 'ROL');
UPDATE dbo.sunat_unidades_medida SET familia = 'CONTEO', nivel_jerarquia = 4, es_unidad_minima = 0 WHERE codigo_sunat IN ('CT', 'BL', 'MIL');

-- FAMILIA MASA: Nivel 1 GRM -> Nivel 2 KGM -> Nivel 3 TNE
UPDATE dbo.sunat_unidades_medida SET familia = 'MASA', nivel_jerarquia = 1, es_unidad_minima = 1 WHERE codigo_sunat = 'GRM';
UPDATE dbo.sunat_unidades_medida SET familia = 'MASA', nivel_jerarquia = 2, es_unidad_minima = 0 WHERE codigo_sunat = 'KGM';
UPDATE dbo.sunat_unidades_medida SET familia = 'MASA', nivel_jerarquia = 3, es_unidad_minima = 0 WHERE codigo_sunat = 'TNE';

-- FAMILIA VOLUMEN: Nivel 1 MLT -> Nivel 2 LTR -> Nivel 3 GLL
UPDATE dbo.sunat_unidades_medida SET familia = 'VOLUMEN', nivel_jerarquia = 1, es_unidad_minima = 1 WHERE codigo_sunat = 'MLT';
UPDATE dbo.sunat_unidades_medida SET familia = 'VOLUMEN', nivel_jerarquia = 2, es_unidad_minima = 0 WHERE codigo_sunat = 'LTR';
UPDATE dbo.sunat_unidades_medida SET familia = 'VOLUMEN', nivel_jerarquia = 3, es_unidad_minima = 0 WHERE codigo_sunat = 'GLL';

-- FAMILIA LONGITUD: Nivel 1 CMT -> Nivel 2 MTR -> Nivel 3 KMT
UPDATE dbo.sunat_unidades_medida SET familia = 'LONGITUD', nivel_jerarquia = 1, es_unidad_minima = 1 WHERE codigo_sunat = 'CMT';
UPDATE dbo.sunat_unidades_medida SET familia = 'LONGITUD', nivel_jerarquia = 2, es_unidad_minima = 0 WHERE codigo_sunat = 'MTR';
UPDATE dbo.sunat_unidades_medida SET familia = 'LONGITUD', nivel_jerarquia = 3, es_unidad_minima = 0 WHERE codigo_sunat = 'KMT';

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_sunat_um_familia_nivel' AND object_id = OBJECT_ID('dbo.sunat_unidades_medida'))
    CREATE INDEX IX_sunat_um_familia_nivel ON dbo.sunat_unidades_medida (familia, nivel_jerarquia, activo);
GO

-- ==============================================================================
-- 2. EXTENSIÓN DE ALMACEN_PRODUCTO_UNIDADES PARA CADENA JERÁRQUICA ASCENDENTE
-- ==============================================================================

IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'almacen_producto_unidades' AND COLUMN_NAME = 'nivel_orden')
BEGIN
    ALTER TABLE dbo.almacen_producto_unidades ADD
        nivel_orden           INT           NOT NULL CONSTRAINT DF_almacen_pu_nivel_orden DEFAULT (1),
        unidad_inferior_id    INT           NULL,
        cantidad_por_inferior DECIMAL(14,4) NOT NULL CONSTRAINT DF_almacen_pu_cant_inf DEFAULT (1);
END
GO

-- Normalizar filas existentes antes de aplicar constraints estrictos
UPDATE dbo.almacen_producto_unidades
SET es_unidad_venta = CASE WHEN es_unidad_base = 1 THEN 1 ELSE 0 END,
    nivel_orden = CASE WHEN es_unidad_base = 1 THEN 1 ELSE nivel_orden END,
    cantidad_por_inferior = CASE WHEN es_unidad_base = 1 THEN 1 ELSE cantidad_por_inferior END
WHERE es_unidad_venta <> CASE WHEN es_unidad_base = 1 THEN 1 ELSE 0 END;
GO

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'FK_almacen_producto_unidades_inferior')
BEGIN
    ALTER TABLE dbo.almacen_producto_unidades ADD
        CONSTRAINT FK_almacen_producto_unidades_inferior
            FOREIGN KEY (unidad_inferior_id) REFERENCES dbo.almacen_producto_unidades(id);
END
GO

-- Constraint físico: las salidas/ventas son EXCLUSIVAS de la unidad más pequeña (es_unidad_base = 1)
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_almacen_pu_venta_solo_base')
BEGIN
    ALTER TABLE dbo.almacen_producto_unidades ADD
        CONSTRAINT CK_almacen_pu_venta_solo_base CHECK (es_unidad_venta = 0 OR es_unidad_base = 1);
END
GO

-- Constraint físico: integridad de niveles ascendentes
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_almacen_pu_cadena_ascendente')
BEGIN
    ALTER TABLE dbo.almacen_producto_unidades ADD
        CONSTRAINT CK_almacen_pu_cadena_ascendente CHECK (
            (es_unidad_base = 1 AND nivel_orden = 1 AND unidad_inferior_id IS NULL AND cantidad_por_inferior = 1 AND factor_conversion = 1)
            OR
            (es_unidad_base = 0 AND nivel_orden > 1 AND unidad_inferior_id IS NOT NULL AND cantidad_por_inferior > 1 AND factor_conversion > 1)
        );
END
GO

-- Índice único filtrado: máximo una presentación activa por nivel en cada producto
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_almacen_prod_um_nivel' AND object_id = OBJECT_ID('dbo.almacen_producto_unidades'))
BEGIN
    CREATE UNIQUE INDEX UX_almacen_prod_um_nivel
        ON dbo.almacen_producto_unidades (producto_id, nivel_orden)
        WHERE activo = 1;
END
GO

-- ==============================================================================
-- 3. FUNCIONES DE VALIDACIÓN ASCENDENTE Y CONVERSIÓN A UNIDAD MÍNIMA
-- ==============================================================================

-- 3.1 Convierte cualquier cantidad recibida/comprada en unidad mayor a la unidad más pequeña del producto
CREATE OR ALTER FUNCTION dbo.fn_almacen_convertir_a_unidad_minima (
    @producto_id      INT,
    @cantidad         DECIMAL(14,4),
    @unidad_origen_id INT
)
RETURNS DECIMAL(18,4)
AS
BEGIN
    IF @cantidad IS NULL OR @cantidad < 0
        RETURN NULL;

    DECLARE @factor DECIMAL(14,4);

    SELECT @factor = factor_conversion
    FROM dbo.almacen_producto_unidades
    WHERE producto_id = @producto_id
      AND unidad_medida_id = @unidad_origen_id
      AND activo = 1;

    IF @factor IS NULL
        RETURN NULL;

    RETURN ROUND(CAST(@cantidad AS DECIMAL(18,6)) * @factor, 4);
END
GO

-- 3.2 Valida si una unidad SUNAT cumple el orden ascendente estricto para un producto
-- Retorna 'OK' si es válida o el mensaje exacto de infracción de regla de negocio.
CREATE OR ALTER FUNCTION dbo.fn_almacen_validar_siguiente_conversion (
    @producto_id      INT,
    @unidad_medida_id INT
)
RETURNS NVARCHAR(300)
AS
BEGIN
    DECLARE @familia_base VARCHAR(20);
    DECLARE @max_nivel INT;
    DECLARE @um_familia VARCHAR(20);
    DECLARE @um_nivel INT;
    DECLARE @um_nombre NVARCHAR(100);
    DECLARE @um_activa BIT;

    SELECT @familia_base = ub.familia
    FROM dbo.almacen_productos p
    INNER JOIN dbo.sunat_unidades_medida ub ON ub.id = p.unidad_base_id
    WHERE p.id = @producto_id;

    IF @familia_base IS NULL
        RETURN N'El producto solicitado no existe.';

    SELECT
        @um_familia = familia,
        @um_nivel = nivel_jerarquia,
        @um_nombre = nombre,
        @um_activa = activo
    FROM dbo.sunat_unidades_medida
    WHERE id = @unidad_medida_id;

    IF @um_familia IS NULL OR @um_activa = 0
        RETURN N'La unidad de medida SUNAT seleccionada no existe o está inactiva.';

    IF @um_familia <> @familia_base
        RETURN N'La unidad seleccionada pertenece a una familia incompatible (' + @um_familia + N') con la unidad mínima del producto (' + @familia_base + N').';

    IF EXISTS (
        SELECT 1 FROM dbo.almacen_producto_unidades
        WHERE producto_id = @producto_id AND unidad_medida_id = @unidad_medida_id AND activo = 1
    )
        RETURN N'Esta unidad de medida SUNAT ya se encuentra registrada en el producto.';

    SELECT @max_nivel = ISNULL(MAX(nivel_orden), 0)
    FROM dbo.almacen_producto_unidades
    WHERE producto_id = @producto_id AND activo = 1;

    IF @max_nivel = 0
        RETURN N'El producto no tiene unidad mínima base registrada.';

    IF @um_nivel <= @max_nivel
        RETURN N'La unidad ' + @um_nombre + N' (nivel ' + CAST(@um_nivel AS NVARCHAR(10)) + N') no es superior al nivel actual del producto (nivel ' + CAST(@max_nivel AS NVARCHAR(10)) + N').';

    IF @um_nivel > (@max_nivel + 1)
        RETURN N'No se permite saltar niveles de conversión. Debe registrar primero una unidad de nivel ' + CAST(@max_nivel + 1 AS NVARCHAR(10)) + N' antes de registrar ' + @um_nombre + N' (nivel ' + CAST(@um_nivel AS NVARCHAR(10)) + N').';

    RETURN N'OK';
END
GO

-- 3.3 Inline TVF actualizada: resumen incluyendo nivel máximo alcanzado
CREATE OR ALTER FUNCTION dbo.fn_almacen_resumen_unidades_producto (
    @producto_id INT
)
RETURNS TABLE
AS
RETURN (
    SELECT
        @producto_id AS producto_id,
        COUNT(1) AS total_unidades,
        ISNULL(MAX(pu.nivel_orden), 1) AS nivel_maximo,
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
-- 4. PROCEDIMIENTOS ALMACENADOS ACTUALIZADOS (CONVERSIONES ASCENDENTES ESTRICTAS)
-- ==============================================================================

-- 4.1 Recálculo en cascada de factores acumulados hacia la unidad mínima
CREATE OR ALTER PROCEDURE dbo.sp_almacen_recalcular_factores_producto
    @producto_id INT
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @id INT, @nivel INT, @cant_inf DECIMAL(14,4), @factor_acum DECIMAL(14,4) = 1;

    DECLARE cur CURSOR LOCAL FAST_FORWARD FOR
        SELECT id, nivel_orden, cantidad_por_inferior
        FROM dbo.almacen_producto_unidades
        WHERE producto_id = @producto_id AND activo = 1
        ORDER BY nivel_orden ASC;

    OPEN cur;
    FETCH NEXT FROM cur INTO @id, @nivel, @cant_inf;

    WHILE @@FETCH_STATUS = 0
    BEGIN
        IF @nivel = 1
            SET @factor_acum = 1;
        ELSE
            SET @factor_acum = ROUND(@factor_acum * @cant_inf, 4);

        UPDATE dbo.almacen_producto_unidades
        SET factor_conversion = @factor_acum,
            updated_at = GETDATE()
        WHERE id = @id
          AND factor_conversion <> @factor_acum;

        FETCH NEXT FROM cur INTO @id, @nivel, @cant_inf;
    END

    CLOSE cur;
    DEALLOCATE cur;
END
GO

-- 4.2 Detalle completo del producto + cadena jerárquica ordenada + siguientes unidades permitidas
CREATE OR ALTER PROCEDURE dbo.sp_almacen_obtener_producto_detalle
    @producto_id INT
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @familia_base VARCHAR(20);
    DECLARE @nivel_actual INT;

    SELECT @familia_base = ub.familia
    FROM dbo.almacen_productos p
    INNER JOIN dbo.sunat_unidades_medida ub ON ub.id = p.unidad_base_id
    WHERE p.id = @producto_id;

    SELECT @nivel_actual = ISNULL(MAX(nivel_orden), 1)
    FROM dbo.almacen_producto_unidades
    WHERE producto_id = @producto_id AND activo = 1;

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
        ub.familia AS unidad_base_familia,
        p.stock_minimo,
        p.activo,
        p.motivo_baja,
        p.fecha_baja,
        CAST(p.dado_de_baja_por AS NVARCHAR(36)) AS dado_de_baja_por,
        CAST(p.creado_por AS NVARCHAR(36)) AS creado_por,
        CAST(p.actualizado_por AS NVARCHAR(36)) AS actualizado_por,
        p.created_at,
        p.updated_at,
        @nivel_actual AS nivel_maximo,
        ISNULL((
            SELECT
                pu.id,
                pu.unidad_medida_id AS unidadMedidaId,
                um.codigo_sunat AS codigoSunat,
                um.nombre AS unidadNombre,
                um.abreviatura AS unidadAbreviatura,
                um.permite_decimales AS permiteDecimales,
                um.familia,
                um.nivel_jerarquia AS nivelJerarquia,
                pu.nivel_orden AS nivelOrden,
                pu.unidad_inferior_id AS unidadInferiorId,
                um_inf.codigo_sunat AS unidadInferiorCodigo,
                um_inf.nombre AS unidadInferiorNombre,
                um_inf.abreviatura AS unidadInferiorAbreviatura,
                pu.cantidad_por_inferior AS cantidadPorInferior,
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
            LEFT JOIN dbo.almacen_producto_unidades pu_inf ON pu_inf.id = pu.unidad_inferior_id
            LEFT JOIN dbo.sunat_unidades_medida um_inf ON um_inf.id = pu_inf.unidad_medida_id
            WHERE pu.producto_id = p.id
              AND pu.activo = 1
            ORDER BY pu.nivel_orden ASC
            FOR JSON PATH
        ), '[]') AS unidades_json,
        ISNULL((
            SELECT
                s.id,
                s.codigo_sunat AS codigoSunat,
                s.nombre,
                s.abreviatura,
                s.familia,
                s.nivel_jerarquia AS nivelJerarquia,
                s.permite_decimales AS permiteDecimales
            FROM dbo.sunat_unidades_medida s
            WHERE s.activo = 1
              AND s.familia = @familia_base
              AND s.nivel_jerarquia = (@nivel_actual + 1)
              AND NOT EXISTS (
                  SELECT 1 FROM dbo.almacen_producto_unidades pu
                  WHERE pu.producto_id = p.id AND pu.unidad_medida_id = s.id AND pu.activo = 1
              )
            ORDER BY
                CASE s.codigo_sunat
                    WHEN 'PK' THEN 1
                    WHEN 'BX' THEN 1
                    WHEN 'CT' THEN 1
                    ELSE 99
                END,
                s.nombre ASC
            FOR JSON PATH
        ), '[]') AS siguientes_unidades_json
    FROM dbo.almacen_productos p
    INNER JOIN dbo.almacen_categorias c ON c.id = p.categoria_id
    INNER JOIN dbo.sunat_unidades_medida ub ON ub.id = p.unidad_base_id
    WHERE p.id = @producto_id;
END
GO

-- 4.3 Registrar producto OBLIGATORIAMENTE en su unidad más pequeña (Nivel 1)
CREATE OR ALTER PROCEDURE dbo.sp_almacen_registrar_producto
    @nombre           NVARCHAR(200),
    @descripcion      NVARCHAR(1000) = NULL,
    @categoria_id     INT,
    @unidad_base_id   INT,
    @stock_minimo     DECIMAL(14,4) = 0,
    @precio_compra_ref DECIMAL(12,2) = NULL,
    @precio_venta_ref  DECIMAL(12,2) = NULL,
    @usuario_id       NVARCHAR(36) = NULL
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

    IF (@precio_compra_ref IS NOT NULL AND @precio_compra_ref < 0) OR (@precio_venta_ref IS NOT NULL AND @precio_venta_ref < 0)
        THROW 51009, N'Los precios referenciales no pueden ser negativos.', 1;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_categorias WHERE id = @categoria_id AND activo = 1)
        THROW 51003, N'La categoría seleccionada no existe o se encuentra inactiva.', 1;

    -- REGLA OBLIGATORIA: Solo se permite registrar el producto en su unidad más pequeña (es_unidad_minima = 1, nivel_jerarquia = 1)
    DECLARE @um_minima BIT, @um_nivel INT, @um_nombre NVARCHAR(100), @um_activa BIT;
    SELECT
        @um_minima = es_unidad_minima,
        @um_nivel = nivel_jerarquia,
        @um_nombre = nombre,
        @um_activa = activo
    FROM dbo.sunat_unidades_medida
    WHERE id = @unidad_base_id;

    IF @um_activa IS NULL OR @um_activa = 0
        THROW 51004, N'La unidad de medida base SUNAT seleccionada no existe o se encuentra inactiva.', 1;

    IF @um_minima <> 1 OR @um_nivel <> 1
    BEGIN
        DECLARE @msg_minima NVARCHAR(300) = N'Todo producto debe registrarse obligatoriamente con su unidad de medida más pequeña (Nivel 1). No se permite registrar directamente en ' + @um_nombre + N' (Nivel ' + CAST(@um_nivel AS NVARCHAR(10)) + N').';
        THROW 51040, @msg_minima, 1;
    END

    DECLARE @usuario_uid UNIQUEIDENTIFIER = TRY_CONVERT(UNIQUEIDENTIFIER, @usuario_id);
    IF @usuario_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE id = @usuario_uid)
        SET @usuario_uid = NULL;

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

        -- Nivel 1 obligatorio: unidad más pequeña (única habilitada para salidas/ventas)
        INSERT INTO dbo.almacen_producto_unidades (
            producto_id, unidad_medida_id, nivel_orden, unidad_inferior_id,
            cantidad_por_inferior, factor_conversion,
            es_unidad_base, es_unidad_compra, es_unidad_venta,
            precio_compra_ref, precio_venta_ref, activo
        )
        VALUES (
            @producto_id, @unidad_base_id, 1, NULL,
            1, 1,
            1, 1, 1,
            @precio_compra_ref, @precio_venta_ref, 1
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

-- 4.4 Agregar conversión ascendente secuencial (Nivel N sobre Nivel N-1, sin saltar niveles)
CREATE OR ALTER PROCEDURE dbo.sp_almacen_agregar_conversion
    @producto_id                INT,
    @unidad_medida_id           INT,
    @cantidad_por_inferior      DECIMAL(14,4),
    @es_unidad_compra           BIT = 0,
    @precio_compra_ref          DECIMAL(12,2) = NULL,
    @codigo_barras_presentacion VARCHAR(50) = NULL,
    @usuario_id                 NVARCHAR(36) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_productos WHERE id = @producto_id)
        THROW 51020, N'El producto solicitado no existe.', 1;

    IF EXISTS (SELECT 1 FROM dbo.almacen_productos WHERE id = @producto_id AND activo = 0)
        THROW 51021, N'No se pueden agregar conversiones a un producto dado de baja.', 1;

    IF @cantidad_por_inferior IS NULL OR @cantidad_por_inferior <= 1
        THROW 51042, N'La cantidad equivalente respecto a la unidad inmediata inferior debe ser estrictamente mayor a 1 (ej. 1 Paquete = 12 Unidades).', 1;

    IF @precio_compra_ref IS NOT NULL AND @precio_compra_ref < 0
        THROW 51009, N'El precio referencial de compra no puede ser negativo.', 1;

    SET @codigo_barras_presentacion = NULLIF(LTRIM(RTRIM(ISNULL(@codigo_barras_presentacion, ''))), '');

    -- Validación estricta de orden ascendente (sin saltar niveles) vía función SQL
    DECLARE @validacion NVARCHAR(300) = dbo.fn_almacen_validar_siguiente_conversion(@producto_id, @unidad_medida_id);
    IF @validacion <> N'OK'
        THROW 51041, @validacion, 1;

    DECLARE @inferior_id INT;
    DECLARE @nivel_inferior INT;
    DECLARE @factor_inferior DECIMAL(14,4);

    SELECT TOP 1
        @inferior_id = id,
        @nivel_inferior = nivel_orden,
        @factor_inferior = factor_conversion
    FROM dbo.almacen_producto_unidades
    WHERE producto_id = @producto_id AND activo = 1
    ORDER BY nivel_orden DESC;

    DECLARE @nuevo_nivel INT = @nivel_inferior + 1;
    DECLARE @factor_acumulado DECIMAL(14,4) = ROUND(@factor_inferior * @cantidad_por_inferior, 4);

    DECLARE @usuario_uid UNIQUEIDENTIFIER = TRY_CONVERT(UNIQUEIDENTIFIER, @usuario_id);
    IF @usuario_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE id = @usuario_uid)
        SET @usuario_uid = NULL;

    BEGIN TRANSACTION;
    BEGIN TRY
        IF @es_unidad_compra = 1
        BEGIN
            UPDATE dbo.almacen_producto_unidades
            SET es_unidad_compra = 0, updated_at = GETDATE()
            WHERE producto_id = @producto_id AND activo = 1 AND es_unidad_compra = 1;
        END

        -- Si existió una fila previamente desactivada con la misma unidad_medida_id, se reactiva en la cima de la cadena
        IF EXISTS (
            SELECT 1 FROM dbo.almacen_producto_unidades
            WHERE producto_id = @producto_id AND unidad_medida_id = @unidad_medida_id AND activo = 0
        )
        BEGIN
            UPDATE dbo.almacen_producto_unidades
            SET nivel_orden = @nuevo_nivel,
                unidad_inferior_id = @inferior_id,
                cantidad_por_inferior = @cantidad_por_inferior,
                factor_conversion = @factor_acumulado,
                es_unidad_base = 0,
                es_unidad_compra = ISNULL(@es_unidad_compra, 0),
                es_unidad_venta = 0, -- Salida/venta estrictamente prohibida en unidades mayores
                precio_compra_ref = @precio_compra_ref,
                precio_venta_ref = NULL,
                codigo_barras_presentacion = @codigo_barras_presentacion,
                activo = 1,
                updated_at = GETDATE()
            WHERE producto_id = @producto_id AND unidad_medida_id = @unidad_medida_id;
        END
        ELSE
        BEGIN
            INSERT INTO dbo.almacen_producto_unidades (
                producto_id, unidad_medida_id, nivel_orden, unidad_inferior_id,
                cantidad_por_inferior, factor_conversion,
                es_unidad_base, es_unidad_compra, es_unidad_venta,
                precio_compra_ref, precio_venta_ref, codigo_barras_presentacion, activo
            )
            VALUES (
                @producto_id, @unidad_medida_id, @nuevo_nivel, @inferior_id,
                @cantidad_por_inferior, @factor_acumulado,
                0, ISNULL(@es_unidad_compra, 0), 0,
                @precio_compra_ref, NULL, @codigo_barras_presentacion, 1
            );
        END

        UPDATE dbo.almacen_productos
        SET actualizado_por = @usuario_uid, updated_at = GETDATE()
        WHERE id = @producto_id;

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

-- 4.5 Actualizar una conversión existente y recalcular factores acumulados en cascada
CREATE OR ALTER PROCEDURE dbo.sp_almacen_actualizar_conversion
    @producto_id                INT,
    @conversion_id              INT,
    @cantidad_por_inferior      DECIMAL(14,4),
    @es_unidad_compra           BIT = 0,
    @precio_compra_ref          DECIMAL(12,2) = NULL,
    @codigo_barras_presentacion VARCHAR(50) = NULL,
    @usuario_id                 NVARCHAR(36) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_productos WHERE id = @producto_id AND activo = 1)
        THROW 51020, N'El producto no existe o se encuentra dado de baja.', 1;

    DECLARE @es_base BIT;
    SELECT @es_base = es_unidad_base
    FROM dbo.almacen_producto_unidades
    WHERE id = @conversion_id AND producto_id = @producto_id AND activo = 1;

    IF @es_base IS NULL
        THROW 51043, N'La conversión solicitada no existe para este producto.', 1;

    IF @es_base = 1
        THROW 51043, N'No puede modificar el factor de la unidad mínima base (siempre es 1).', 1;

    IF @cantidad_por_inferior IS NULL OR @cantidad_por_inferior <= 1
        THROW 51042, N'La cantidad equivalente respecto a la unidad inmediata inferior debe ser estrictamente mayor a 1.', 1;

    IF @precio_compra_ref IS NOT NULL AND @precio_compra_ref < 0
        THROW 51009, N'El precio referencial de compra no puede ser negativo.', 1;

    SET @codigo_barras_presentacion = NULLIF(LTRIM(RTRIM(ISNULL(@codigo_barras_presentacion, ''))), '');

    DECLARE @usuario_uid UNIQUEIDENTIFIER = TRY_CONVERT(UNIQUEIDENTIFIER, @usuario_id);
    IF @usuario_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE id = @usuario_uid)
        SET @usuario_uid = NULL;

    BEGIN TRANSACTION;
    BEGIN TRY
        IF @es_unidad_compra = 1
        BEGIN
            UPDATE dbo.almacen_producto_unidades
            SET es_unidad_compra = 0, updated_at = GETDATE()
            WHERE producto_id = @producto_id AND activo = 1 AND id <> @conversion_id;
        END

        UPDATE dbo.almacen_producto_unidades
        SET cantidad_por_inferior = @cantidad_por_inferior,
            es_unidad_compra = ISNULL(@es_unidad_compra, 0),
            precio_compra_ref = @precio_compra_ref,
            codigo_barras_presentacion = @codigo_barras_presentacion,
            updated_at = GETDATE()
        WHERE id = @conversion_id;

        -- Garantizar que al menos una unidad quede marcada como compra predeterminada
        IF NOT EXISTS (
            SELECT 1 FROM dbo.almacen_producto_unidades
            WHERE producto_id = @producto_id AND activo = 1 AND es_unidad_compra = 1
        )
        BEGIN
            UPDATE dbo.almacen_producto_unidades
            SET es_unidad_compra = 1, updated_at = GETDATE()
            WHERE producto_id = @producto_id AND activo = 1 AND es_unidad_base = 1;
        END

        -- Recalcular factores acumulados en cascada hacia todos los niveles superiores
        EXEC dbo.sp_almacen_recalcular_factores_producto @producto_id = @producto_id;

        UPDATE dbo.almacen_productos
        SET actualizado_por = @usuario_uid, updated_at = GETDATE()
        WHERE id = @producto_id;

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

-- 4.6 Eliminar conversión (SOLO permite eliminar el último nivel superior — protege la cadena LIFO)
CREATE OR ALTER PROCEDURE dbo.sp_almacen_eliminar_conversion
    @producto_id   INT,
    @conversion_id INT,
    @usuario_id    NVARCHAR(36) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_productos WHERE id = @producto_id AND activo = 1)
        THROW 51020, N'El producto no existe o se encuentra dado de baja.', 1;

    DECLARE @nivel INT, @es_base BIT, @era_compra BIT;
    SELECT
        @nivel = nivel_orden,
        @es_base = es_unidad_base,
        @era_compra = es_unidad_compra
    FROM dbo.almacen_producto_unidades
    WHERE id = @conversion_id AND producto_id = @producto_id AND activo = 1;

    IF @nivel IS NULL
        THROW 51043, N'La conversión solicitada no existe para este producto.', 1;

    IF @es_base = 1 OR @nivel = 1
        THROW 51044, N'No puede eliminar la unidad más pequeña (Nivel 1) del producto.', 1;

    DECLARE @max_nivel INT = (
        SELECT MAX(nivel_orden) FROM dbo.almacen_producto_unidades
        WHERE producto_id = @producto_id AND activo = 1
    );

    IF @nivel < @max_nivel
    BEGIN
        DECLARE @msg_lifo NVARCHAR(300) = N'No puede eliminar el nivel ' + CAST(@nivel AS NVARCHAR(10)) + N' mientras exista una unidad superior (nivel ' + CAST(@max_nivel AS NVARCHAR(10)) + N'). Elimine primero las unidades mayores en orden descendente.';
        THROW 51044, @msg_lifo, 1;
    END

    DECLARE @usuario_uid UNIQUEIDENTIFIER = TRY_CONVERT(UNIQUEIDENTIFIER, @usuario_id);
    IF @usuario_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE id = @usuario_uid)
        SET @usuario_uid = NULL;

    BEGIN TRANSACTION;
    BEGIN TRY
        UPDATE dbo.almacen_producto_unidades
        SET activo = 0,
            es_unidad_compra = 0,
            updated_at = GETDATE()
        WHERE id = @conversion_id;

        -- Si era la unidad de compra predeterminada, regresa a la unidad inmediata inferior activa
        IF @era_compra = 1
        BEGIN
            UPDATE dbo.almacen_producto_unidades
            SET es_unidad_compra = 1, updated_at = GETDATE()
            WHERE id = (
                SELECT TOP 1 id FROM dbo.almacen_producto_unidades
                WHERE producto_id = @producto_id AND activo = 1
                ORDER BY nivel_orden DESC
            );
        END

        UPDATE dbo.almacen_productos
        SET actualizado_por = @usuario_uid, updated_at = GETDATE()
        WHERE id = @producto_id;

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

-- 4.7 Actualizar ficha maestra del producto (protege unidad mínima si ya existen conversiones ascendentes)
CREATE OR ALTER PROCEDURE dbo.sp_almacen_actualizar_producto
    @producto_id      INT,
    @nombre           NVARCHAR(200),
    @descripcion      NVARCHAR(1000) = NULL,
    @categoria_id     INT,
    @unidad_base_id   INT,
    @stock_minimo     DECIMAL(14,4) = 0,
    @precio_compra_ref DECIMAL(12,2) = NULL,
    @precio_venta_ref  DECIMAL(12,2) = NULL,
    @unidad_compra_id  INT = NULL,
    @usuario_id       NVARCHAR(36) = NULL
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

    IF (@precio_compra_ref IS NOT NULL AND @precio_compra_ref < 0) OR (@precio_venta_ref IS NOT NULL AND @precio_venta_ref < 0)
        THROW 51009, N'Los precios referenciales no pueden ser negativos.', 1;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_categorias WHERE id = @categoria_id AND activo = 1)
        THROW 51003, N'La categoría seleccionada no existe o se encuentra inactiva.', 1;

    DECLARE @unidad_base_actual INT = (SELECT unidad_base_id FROM dbo.almacen_productos WHERE id = @producto_id);
    DECLARE @um_minima BIT, @um_nivel INT, @um_familia VARCHAR(20), @um_activa BIT;
    SELECT
        @um_minima = es_unidad_minima,
        @um_nivel = nivel_jerarquia,
        @um_familia = familia,
        @um_activa = activo
    FROM dbo.sunat_unidades_medida
    WHERE id = @unidad_base_id;

    IF @um_activa IS NULL OR @um_activa = 0
        THROW 51004, N'La unidad de medida base SUNAT seleccionada no existe o se encuentra inactiva.', 1;

    IF @um_minima <> 1 OR @um_nivel <> 1
        THROW 51040, N'La unidad base del producto debe ser obligatoriamente una unidad mínima (Nivel 1).', 1;

    IF @unidad_base_id <> @unidad_base_actual
    BEGIN
        IF EXISTS (SELECT 1 FROM dbo.almacen_producto_unidades WHERE producto_id = @producto_id AND activo = 1 AND nivel_orden > 1)
            THROW 51045, N'No puede cambiar la unidad mínima del producto mientras tenga conversiones ascendentes registradas. Elimine primero las unidades superiores.', 1;
    END

    DECLARE @usuario_uid UNIQUEIDENTIFIER = TRY_CONVERT(UNIQUEIDENTIFIER, @usuario_id);
    IF @usuario_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE id = @usuario_uid)
        SET @usuario_uid = NULL;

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

        UPDATE dbo.almacen_producto_unidades
        SET unidad_medida_id = @unidad_base_id,
            precio_compra_ref = @precio_compra_ref,
            precio_venta_ref = @precio_venta_ref,
            es_unidad_venta = 1,
            updated_at = GETDATE()
        WHERE producto_id = @producto_id AND es_unidad_base = 1 AND activo = 1;

        IF @unidad_compra_id IS NOT NULL
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM dbo.almacen_producto_unidades
                WHERE producto_id = @producto_id AND unidad_medida_id = @unidad_compra_id AND activo = 1
            )
                THROW 51046, N'La unidad de compra seleccionada no está registrada en este producto.', 1;

            UPDATE dbo.almacen_producto_unidades
            SET es_unidad_compra = CASE WHEN unidad_medida_id = @unidad_compra_id THEN 1 ELSE 0 END,
                updated_at = GETDATE()
            WHERE producto_id = @producto_id AND activo = 1;
        END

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

-- 4.8 Catálogos unificados con metadata de jerarquía SUNAT (minima, nivel, familia)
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
                permite_decimales AS permiteDecimales,
                familia,
                nivel_jerarquia AS nivelJerarquia,
                es_unidad_minima AS esUnidadMinima
            FROM dbo.sunat_unidades_medida
            WHERE activo = 1
            ORDER BY
                CASE familia
                    WHEN 'CONTEO'   THEN 1
                    WHEN 'MASA'     THEN 2
                    WHEN 'VOLUMEN'  THEN 3
                    WHEN 'LONGITUD' THEN 4
                    ELSE 9
                END,
                nivel_jerarquia ASC,
                CASE codigo_sunat
                    WHEN 'NIU' THEN 1
                    WHEN 'PK'  THEN 1
                    WHEN 'BX'  THEN 1
                    WHEN 'CT'  THEN 1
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

PRINT 'Migración 038_almacen_jerarquia_unidades_ascendente aplicada correctamente en DBCIPBeneficios.';
GO
