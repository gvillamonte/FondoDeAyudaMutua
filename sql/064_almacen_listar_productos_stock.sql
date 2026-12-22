-- ==============================================================================
-- Migración 064: Incluir stock_actual_total en sp_almacen_listar_productos
-- Fecha: 2026-12-17
-- Descripción:
--   Agrega el cálculo de stock_actual_total (suma de dbo.almacen_stock por
--   producto) al listado paginado de productos para mostrar el stock disponible
--   en la lista de productos.
-- ==============================================================================

SET NOCOUNT ON;
GO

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
        ISNULL((SELECT SUM(s.stock_actual) FROM dbo.almacen_stock s WHERE s.producto_id = p.id), 0) AS stock_actual_total,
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
