-- ==============================================================================
-- MIGRACIÓN 043: Mostrar Todas las Unidades de Medida SUNAT en Unidad Mayor
--                y Validación Flexible de Orden Ascendente
-- Base de datos: DBCIPBeneficios (SQL Server)
-- Cambios:
--   1. sp_almacen_obtener_producto_detalle devuelve TODAS las unidades activas
--      del Catálogo 03 SUNAT (68 códigos) en siguientes_unidades_json para el
--      desplegable "Unidad Mayor", sin ocultar opciones por nivel o familia.
--   2. fn_almacen_validar_siguiente_conversion valida únicamente:
--      - Existencia y vigencia de la unidad en Catálogo 03 SUNAT.
--      - Anti-duplicados por producto (DUPLICADO -> 51049 / HTTP 409).
--      - Orden ascendente dentro de la misma familia SUNAT (no permite bajar de
--        jerarquía, ej.: PAQUETE después de CAJA, ni GRAMO después de KILOGRAMO).
--      - Permite saltos directos ascendentes (ej.: UNIDAD -> CAJA) y empaques
--        sobre cualquier unidad base, mientras sp_almacen_agregar_conversion
--        valida equivalencia estrictamente mayor y múltiplo entero exacto.
-- Idempotente: puede ejecutarse múltiples veces sin error.
-- ==============================================================================

USE DBCIPBeneficios;
GO

SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

-- ==============================================================================
-- 1. FUNCIÓN DE VALIDACIÓN DE CONVERSIÓN ASCENDENTE (SIN BLOQUEO DE SALTOS)
-- ==============================================================================

CREATE OR ALTER FUNCTION dbo.fn_almacen_validar_siguiente_conversion (
    @producto_id      INT,
    @unidad_medida_id INT
)
RETURNS NVARCHAR(300)
AS
BEGIN
    DECLARE @um_familia VARCHAR(20);
    DECLARE @um_nivel INT;
    DECLARE @um_nombre NVARCHAR(100);
    DECLARE @um_codigo VARCHAR(10);
    DECLARE @um_activa BIT;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_productos WHERE id = @producto_id)
        RETURN N'El producto solicitado no existe.';

    SELECT
        @um_familia = familia,
        @um_nivel = nivel_jerarquia,
        @um_nombre = nombre,
        @um_codigo = codigo_sunat,
        @um_activa = activo
    FROM dbo.sunat_unidades_medida
    WHERE id = @unidad_medida_id;

    IF @um_familia IS NULL OR @um_activa = 0
        RETURN N'La unidad de medida SUNAT seleccionada no existe en el Catálogo 03 oficial o está inactiva.';

    -- 1. Anti-duplicados por producto (incluyendo unidad base y conversiones ya activas)
    IF EXISTS (
        SELECT 1 FROM dbo.almacen_producto_unidades
        WHERE producto_id = @producto_id AND unidad_medida_id = @unidad_medida_id AND activo = 1
    )
        RETURN N'DUPLICADO: La unidad ' + @um_codigo + N' (' + @um_nombre + N') ya está registrada en las conversiones de este producto. No se permite repetir unidades.';

    -- 2. Obtener última unidad registrada en la cadena del producto
    DECLARE @ultima_familia VARCHAR(20);
    DECLARE @ultimo_nivel_jerarquia INT;
    DECLARE @ultimo_nombre NVARCHAR(100);

    SELECT TOP 1
        @ultima_familia = um.familia,
        @ultimo_nivel_jerarquia = um.nivel_jerarquia,
        @ultimo_nombre = um.nombre
    FROM dbo.almacen_producto_unidades pu
    INNER JOIN dbo.sunat_unidades_medida um ON um.id = pu.unidad_medida_id
    WHERE pu.producto_id = @producto_id AND pu.activo = 1
    ORDER BY pu.nivel_orden DESC;

    IF @ultima_familia IS NULL
        RETURN N'El producto no tiene unidad mínima base registrada.';

    -- 3. Si pertenece a la misma familia física/empaque, validar que no sea descendente
    IF @um_familia = @ultima_familia AND @um_nivel < @ultimo_nivel_jerarquia
        RETURN N'Orden no ascendente: la unidad ' + @um_nombre + N' es menor que la última unidad registrada (' + @ultimo_nombre + N'). Las conversiones deben agregarse en orden ascendente.';

    RETURN N'OK';
END
GO

-- ==============================================================================
-- 2. DETALLE DE PRODUCTO CON TODAS LAS UNIDADES SUNAT DISPONIBLES EN UNIDAD MAYOR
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

PRINT 'Migración 043_almacen_conversiones_todas_unidades aplicada correctamente.';
GO
