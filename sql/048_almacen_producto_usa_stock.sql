-- ==============================================================================
-- MIGRACIÓN 048: CONTROL DE STOCK POR PRODUCTO (usa_stock)
-- Base de datos: DBCIPBeneficios (APP_DB — SQL Server)
-- Descripción:
--   1. Agrega columna `usa_stock BIT NOT NULL DEFAULT (1)` a `dbo.almacen_productos`.
--      Todos los productos existentes quedan automáticamente con `usa_stock = 1`.
--   2. Actualiza SPs de Productos:
--      - sp_almacen_listar_productos: retorna usa_stock y permite filtrar por @usa_stock.
--      - sp_almacen_obtener_producto_detalle: retorna usa_stock y stock_actual_total.
--      - sp_almacen_registrar_producto: recibe @usa_stock (default 1); si 0, fuerza stock_minimo = 0.
--      - sp_almacen_actualizar_producto: recibe @usa_stock (default 1); bloquea (51051)
--        desactivar stock si el producto tiene stock_actual_total > 0; si 0, fuerza stock_minimo = 0.
--   3. Actualiza SPs de Stock, Mermas e Ingresos para excluir/bloquear productos con usa_stock = 0:
--      - sp_almacen_consultar_stock
--      - sp_almacen_registrar_ingreso_stock (51071)
--      - sp_almacen_registrar_merma / sp_almacen_editar_merma / sp_almacen_confirmar_merma (51071)
--      - sp_almacen_registrar_ingreso / sp_almacen_editar_ingreso / sp_almacen_confirmar_ingreso (51115)
-- Idempotente: segura de ejecutar múltiples veces.
-- ==============================================================================

SET NOCOUNT ON;
GO

-- ==============================================================================
-- 1. COLUMNA usa_stock E ÍNDICE EN dbo.almacen_productos
-- ==============================================================================

IF COL_LENGTH('dbo.almacen_productos', 'usa_stock') IS NULL
BEGIN
    ALTER TABLE dbo.almacen_productos
        ADD usa_stock BIT NOT NULL CONSTRAINT DF_almacen_productos_usa_stock DEFAULT (1);
END
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = 'IX_almacen_productos_usa_stock_activo'
      AND object_id = OBJECT_ID('dbo.almacen_productos')
)
BEGIN
    CREATE INDEX IX_almacen_productos_usa_stock_activo
        ON dbo.almacen_productos (activo, usa_stock);
END
GO

-- ==============================================================================
-- 2. SP LISTAR PRODUCTOS (retorna usa_stock y filtra opcionalmente @usa_stock)
-- ==============================================================================

CREATE OR ALTER PROCEDURE dbo.sp_almacen_listar_productos
    @search        NVARCHAR(200) = NULL,
    @categoria_id  INT = NULL,
    @estado        VARCHAR(20) = 'ACTIVO', -- ACTIVO | INACTIVO | TODOS
    @usa_stock     BIT = NULL,             -- 1 = Solo con stock | 0 = Solo sin stock | NULL = Todos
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
        p.usa_stock,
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
      AND (@usa_stock IS NULL OR p.usa_stock = @usa_stock)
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

-- ==============================================================================
-- 3. SP OBTENER DETALLE DE PRODUCTO (incluye usa_stock y stock_actual_total)
-- ==============================================================================

CREATE OR ALTER PROCEDURE dbo.sp_almacen_obtener_producto_detalle
    @producto_id INT
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @nivel_actual INT;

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
        p.usa_stock,
        p.stock_minimo,
        ISNULL((SELECT SUM(s.stock_actual) FROM dbo.almacen_stock s WHERE s.producto_id = p.id), 0) AS stock_actual_total,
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
            ORDER BY
                CASE s.codigo_sunat
                    WHEN 'PK'  THEN 1
                    WHEN 'BX'  THEN 2
                    WHEN 'DZN' THEN 3
                    WHEN 'BG'  THEN 4
                    WHEN 'CT'  THEN 5
                    WHEN 'MLL' THEN 6
                    WHEN 'PF'  THEN 7
                    WHEN 'RM'  THEN 8
                    WHEN 'KGM' THEN 9
                    WHEN 'LTR' THEN 10
                    WHEN 'MTR' THEN 11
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

-- ==============================================================================
-- 4. SP REGISTRAR PRODUCTO (soporta @usa_stock)
-- ==============================================================================

CREATE OR ALTER PROCEDURE dbo.sp_almacen_registrar_producto
    @nombre            NVARCHAR(200),
    @descripcion       NVARCHAR(1000) = NULL,
    @categoria_id      INT,
    @unidad_base_id    INT,
    @usa_stock         BIT = 1,
    @stock_minimo      DECIMAL(14,4) = 0,
    @precio_compra_ref DECIMAL(12,2) = NULL,
    @precio_venta_ref  DECIMAL(12,2) = NULL,
    @usuario_id        NVARCHAR(36) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    SET @nombre = LTRIM(RTRIM(ISNULL(@nombre, '')));
    SET @descripcion = NULLIF(LTRIM(RTRIM(ISNULL(@descripcion, ''))), '');
    SET @usa_stock = ISNULL(@usa_stock, 1);

    IF @usa_stock = 0
        SET @stock_minimo = 0;

    IF LEN(@nombre) < 2
        THROW 51001, N'El nombre del producto es obligatorio y debe tener al menos 2 caracteres.', 1;

    IF @stock_minimo < 0
        THROW 51002, N'El stock mínimo no puede ser negativo.', 1;

    IF (@precio_compra_ref IS NOT NULL AND @precio_compra_ref < 0) OR (@precio_venta_ref IS NOT NULL AND @precio_venta_ref < 0)
        THROW 51009, N'Los precios referenciales no pueden ser negativos.', 1;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_categorias WHERE id = @categoria_id AND activo = 1)
        THROW 51003, N'La categoría seleccionada no existe o se encuentra inactiva.', 1;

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
            categoria_id, unidad_base_id, usa_stock, stock_minimo,
            activo, creado_por, actualizado_por
        )
        VALUES (
            @codigo, @codigo_barras, @nombre, @descripcion,
            @categoria_id, @unidad_base_id, @usa_stock, @stock_minimo,
            1, @usuario_uid, @usuario_uid
        );

        SET @producto_id = SCOPE_IDENTITY();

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

-- ==============================================================================
-- 5. SP ACTUALIZAR PRODUCTO (valida stock actual = 0 para desactivar usa_stock)
-- ==============================================================================

CREATE OR ALTER PROCEDURE dbo.sp_almacen_actualizar_producto
    @producto_id       INT,
    @nombre            NVARCHAR(200),
    @descripcion       NVARCHAR(1000) = NULL,
    @categoria_id      INT,
    @unidad_base_id    INT,
    @usa_stock         BIT = 1,
    @stock_minimo      DECIMAL(14,4) = 0,
    @precio_compra_ref DECIMAL(12,2) = NULL,
    @precio_venta_ref  DECIMAL(12,2) = NULL,
    @unidad_compra_id  INT = NULL,
    @unidad_venta_id   INT = NULL,
    @usuario_id        NVARCHAR(36) = NULL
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
    SET @usa_stock = ISNULL(@usa_stock, 1);

    IF @usa_stock = 0
        SET @stock_minimo = 0;

    IF LEN(@nombre) < 2
        THROW 51001, N'El nombre del producto es obligatorio y debe tener al menos 2 caracteres.', 1;

    IF @stock_minimo < 0
        THROW 51002, N'El stock mínimo no puede ser negativo.', 1;

    IF (@precio_compra_ref IS NOT NULL AND @precio_compra_ref < 0) OR (@precio_venta_ref IS NOT NULL AND @precio_venta_ref < 0)
        THROW 51009, N'Los precios referenciales no pueden ser negativos.', 1;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_categorias WHERE id = @categoria_id AND activo = 1)
        THROW 51003, N'La categoría seleccionada no existe o se encuentra inactiva.', 1;

    DECLARE @unidad_base_actual INT, @usa_stock_actual BIT, @abrev_base_actual VARCHAR(20);
    SELECT
        @unidad_base_actual = p.unidad_base_id,
        @usa_stock_actual = p.usa_stock,
        @abrev_base_actual = ub.abreviatura
    FROM dbo.almacen_productos p
    INNER JOIN dbo.sunat_unidades_medida ub ON ub.id = p.unidad_base_id
    WHERE p.id = @producto_id;

    DECLARE @um_minima BIT, @um_nivel INT, @um_activa BIT;
    SELECT @um_minima = es_unidad_minima, @um_nivel = nivel_jerarquia, @um_activa = activo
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
        -- Regla de integridad: solo se permite desactivar control de stock si el stock actual total es 0
        IF @usa_stock_actual = 1 AND @usa_stock = 0
        BEGIN
            DECLARE @stock_total_actual DECIMAL(14,4) = 0;
            SELECT @stock_total_actual = ISNULL(SUM(stock_actual), 0)
            FROM dbo.almacen_stock WITH (UPDLOCK, HOLDLOCK)
            WHERE producto_id = @producto_id;

            IF @stock_total_actual > 0
            BEGIN
                DECLARE @msg_stk_activo NVARCHAR(400) =
                    N'No se puede desactivar el control de stock porque el producto aún tiene stock actual ('
                    + FORMAT(@stock_total_actual, '0.####') + N' ' + ISNULL(@abrev_base_actual, 'UND')
                    + N') en almacén. Regularice el stock a 0 antes de cambiar esta opción.';
                THROW 51051, @msg_stk_activo, 1;
            END
        END

        UPDATE dbo.almacen_productos
        SET nombre = @nombre,
            descripcion = @descripcion,
            categoria_id = @categoria_id,
            unidad_base_id = @unidad_base_id,
            usa_stock = @usa_stock,
            stock_minimo = @stock_minimo,
            actualizado_por = @usuario_uid,
            updated_at = GETDATE()
        WHERE id = @producto_id;

        UPDATE dbo.almacen_producto_unidades
        SET unidad_medida_id = @unidad_base_id,
            precio_compra_ref = @precio_compra_ref,
            precio_venta_ref = @precio_venta_ref,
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

        IF @unidad_venta_id IS NOT NULL
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM dbo.almacen_producto_unidades
                WHERE producto_id = @producto_id AND unidad_medida_id = @unidad_venta_id AND activo = 1
            )
                THROW 51046, N'La unidad de salida/venta seleccionada no está registrada en este producto.', 1;

            UPDATE dbo.almacen_producto_unidades
            SET es_unidad_venta = CASE WHEN unidad_medida_id = @unidad_venta_id THEN 1 ELSE 0 END,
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

-- ==============================================================================
-- 6. SP CONSULTAR STOCK (excluye productos con usa_stock = 0)
-- ==============================================================================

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
      AND (@almacen_id IS NULL OR u.id = @almacen_id)
      AND (@producto_id IS NULL OR p.id = @producto_id)
    ORDER BY u.id ASC, p.nombre ASC;
END
GO

-- ==============================================================================
-- 7. SP INGRESO RÁPIDO DE STOCK (bloquea productos con usa_stock = 0)
-- ==============================================================================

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

    DECLARE @prod_activo BIT, @prod_usa_stock BIT;
    SELECT @prod_activo = activo, @prod_usa_stock = usa_stock
    FROM dbo.almacen_productos
    WHERE id = @producto_id;

    IF @prod_activo IS NULL OR @prod_activo = 0
        THROW 51062, N'El producto seleccionado no existe o está dado de baja.', 1;

    IF @prod_usa_stock = 0
        THROW 51071, N'El producto seleccionado está configurado sin control de stock y no admite ingresos de inventario.', 1;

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

-- ==============================================================================
-- 8. SPs MERMAS: CONFIRMAR, REGISTRAR Y EDITAR (bloquean productos con usa_stock = 0)
-- ==============================================================================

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

        DECLARE @prod_activo BIT, @prod_usa_stock BIT;
        SELECT @prod_activo = activo, @prod_usa_stock = usa_stock
        FROM dbo.almacen_productos
        WHERE id = @producto_id;

        IF @prod_activo IS NULL OR @prod_activo = 0
            THROW 51062, N'El producto asociado a la merma se encuentra dado de baja.', 1;

        IF @prod_usa_stock = 0
            THROW 51071, N'El producto asociado a la merma está configurado sin control de stock y no admite mermas.', 1;

        DECLARE @abrev_base VARCHAR(20), @nombre_almacen NVARCHAR(150);
        SELECT @abrev_base = ub.abreviatura
        FROM dbo.almacen_productos p
        INNER JOIN dbo.sunat_unidades_medida ub ON ub.id = p.unidad_base_id
        WHERE p.id = @producto_id;

        SELECT @nombre_almacen = nombre FROM dbo.almacen_ubicaciones WHERE id = @almacen_id;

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

        UPDATE dbo.almacen_stock
        SET stock_actual = @stock_posterior,
            updated_at = GETDATE()
        WHERE almacen_id = @almacen_id AND producto_id = @producto_id;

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

    DECLARE @prod_activo BIT, @prod_usa_stock BIT;
    SELECT @prod_activo = activo, @prod_usa_stock = usa_stock
    FROM dbo.almacen_productos
    WHERE id = @producto_id;

    IF @prod_activo IS NULL OR @prod_activo = 0
        THROW 51062, N'El producto seleccionado no existe o está dado de baja.', 1;

    IF @prod_usa_stock = 0
        THROW 51071, N'El producto seleccionado está configurado sin control de stock y no admite registro de mermas.', 1;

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

    DECLARE @prod_activo BIT, @prod_usa_stock BIT;
    SELECT @prod_activo = activo, @prod_usa_stock = usa_stock
    FROM dbo.almacen_productos
    WHERE id = @producto_id;

    IF @prod_activo IS NULL OR @prod_activo = 0
        THROW 51062, N'El producto seleccionado no existe o está dado de baja.', 1;

    IF @prod_usa_stock = 0
        THROW 51071, N'El producto seleccionado está configurado sin control de stock y no admite registro de mermas.', 1;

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

-- ==============================================================================
-- 9. SPs INGRESOS DE ALMACÉN: CONFIRMAR, REGISTRAR Y EDITAR (bloquean usa_stock = 0)
-- ==============================================================================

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

        DECLARE @det_id INT, @prod_id INT, @um_id INT, @cant DECIMAL(14,4),
                @factor DECIMAL(14,4), @cant_base DECIMAL(14,4), @det_obs NVARCHAR(500),
                @stock_ant DECIMAL(14,4), @stock_post DECIMAL(14,4), @mov_id INT,
                @prod_activo BIT, @prod_usa_stock BIT;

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

            SET @prod_activo = NULL;
            SET @prod_usa_stock = NULL;
            SELECT @prod_activo = activo, @prod_usa_stock = usa_stock
            FROM dbo.almacen_productos
            WHERE id = @prod_id;

            IF @prod_activo IS NULL OR @prod_activo = 0
            BEGIN
                CLOSE cur_detalles; DEALLOCATE cur_detalles;
                THROW 51105, N'Uno de los productos del detalle no existe o se encuentra dado de baja.', 1;
            END

            IF @prod_usa_stock = 0
            BEGIN
                CLOSE cur_detalles; DEALLOCATE cur_detalles;
                THROW 51115, N'Uno de los productos del detalle está configurado sin control de stock y no puede ingresar a inventario.', 1;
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
        INNER JOIN dbo.almacen_productos p ON p.id = d.producto_id
        WHERE p.usa_stock = 0
    )
        THROW 51115, N'Uno o más productos seleccionados están configurados sin control de stock y no pueden incluirse en un ingreso de almacén.', 1;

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
        INNER JOIN dbo.almacen_productos p ON p.id = d.producto_id
        WHERE p.usa_stock = 0
    )
        THROW 51115, N'Uno o más productos seleccionados están configurados sin control de stock y no pueden incluirse en un ingreso de almacén.', 1;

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

PRINT 'Migración 048_almacen_producto_usa_stock aplicada correctamente.';
GO
