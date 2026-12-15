-- ==============================================================================
-- MIGRACIÓN 039: Conversiones Ascendentes Expresadas en Unidad Base
--                + Validación Matemática de Consistencia (Múltiplo Exacto)
-- Base de datos: DBCIPBeneficios (SQL Server)
-- Reglas obligatorias reforzadas en BD:
--   1. Cada unidad mayor se define expresando su equivalencia total en UNIDAD BASE
--      (ej.: Nivel 1 Unidad = 1; Nivel 2 Paquete = 6 UND; Nivel 3 Caja = 36 UND).
--   2. Consistencia ascendente estricta:
--      - equivalencia_unidad_base > factor_nivel_inferior
--      - equivalencia_unidad_base debe ser MÚLTIPLO ENTERO EXACTO del factor del
--        nivel inmediato inferior (ej. 36 / 6 = 6 paquetes por caja).
--      - Valores no divisibles (ej. Caja = 35 cuando Paquete = 6) son RECHAZADOS.
--   3. Consistencia bidireccional al editar un nivel intermedio:
--      - El nuevo valor debe ser múltiplo del nivel inferior Y divisor exacto del
--        nivel superior inmediato si existe (recalculando cantidad_por_inferior).
-- Idempotente: puede ejecutarse múltiples veces sin error.
-- ==============================================================================

USE DBCIPBeneficios;
GO

SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

-- ==============================================================================
-- 1. FUNCIÓN DE VALIDACIÓN DE CONSISTENCIA MATEMÁTICA EN UNIDAD BASE
-- ==============================================================================

CREATE OR ALTER FUNCTION dbo.fn_almacen_validar_consistencia_base (
    @equivalencia_unidad_base DECIMAL(14,4),
    @factor_inferior          DECIMAL(14,4),
    @nombre_inferior          NVARCHAR(100),
    @abreviatura_base         VARCHAR(20)
)
RETURNS NVARCHAR(400)
AS
BEGIN
    IF @equivalencia_unidad_base IS NULL OR @equivalencia_unidad_base <= 1
        RETURN N'La equivalencia en unidad base debe ser estrictamente mayor a 1 ' + @abreviatura_base + N'.';

    IF @factor_inferior IS NULL OR @factor_inferior <= 0
        RETURN N'No se pudo determinar el factor de la unidad inmediata inferior.';

    IF @equivalencia_unidad_base <= @factor_inferior
        RETURN N'La equivalencia en unidad base (' + FORMAT(@equivalencia_unidad_base, '0.####') + N' ' + @abreviatura_base
            + N') debe ser estrictamente mayor a la unidad inmediata inferior ' + @nombre_inferior
            + N' (' + FORMAT(@factor_inferior, '0.####') + N' ' + @abreviatura_base + N').';

    DECLARE @cociente DECIMAL(18,6) = CAST(@equivalencia_unidad_base AS DECIMAL(18,6)) / CAST(@factor_inferior AS DECIMAL(18,6));
    DECLARE @entero BIGINT = CAST(FLOOR(@cociente) AS BIGINT);

    -- Validar múltiplo entero exacto (ej. 36 / 6 = 6 exacto -> 6 * 6 = 36) y al menos 2 unidades del nivel inferior
    IF @entero < 2 OR ROUND(CAST(@entero AS DECIMAL(18,6)) * @factor_inferior, 4) <> ROUND(@equivalencia_unidad_base, 4)
    BEGIN
        DECLARE @ej1 DECIMAL(14,4) = @factor_inferior * 2;
        DECLARE @ej2 DECIMAL(14,4) = @factor_inferior * 3;
        DECLARE @ej3 DECIMAL(14,4) = @factor_inferior * 6;
        RETURN N'Inconsistencia matemática: ' + FORMAT(@equivalencia_unidad_base, '0.####') + N' ' + @abreviatura_base
            + N' no es múltiplo entero exacto de ' + @nombre_inferior
            + N' (' + FORMAT(@factor_inferior, '0.####') + N' ' + @abreviatura_base
            + N'). Ingrese un múltiplo válido (ej.: '
            + FORMAT(@ej1, '0.####') + N', ' + FORMAT(@ej2, '0.####') + N', ' + FORMAT(@ej3, '0.####') + N'...).';
    END

    RETURN N'OK';
END
GO

-- ==============================================================================
-- 2. SP AGREGAR CONVERSIÓN ASCENDENTE EXPRESADA EN UNIDAD BASE
-- ==============================================================================

CREATE OR ALTER PROCEDURE dbo.sp_almacen_agregar_conversion
    @producto_id                INT,
    @unidad_medida_id           INT,
    @equivalencia_unidad_base   DECIMAL(14,4),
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

    IF @precio_compra_ref IS NOT NULL AND @precio_compra_ref < 0
        THROW 51009, N'El precio referencial de compra no puede ser negativo.', 1;

    SET @codigo_barras_presentacion = NULLIF(LTRIM(RTRIM(ISNULL(@codigo_barras_presentacion, ''))), '');

    -- 1. Validación de orden ascendente (sin saltar niveles y misma familia SUNAT)
    DECLARE @validacion_nivel NVARCHAR(300) = dbo.fn_almacen_validar_siguiente_conversion(@producto_id, @unidad_medida_id);
    IF @validacion_nivel <> N'OK'
        THROW 51041, @validacion_nivel, 1;

    DECLARE @inferior_id INT;
    DECLARE @nivel_inferior INT;
    DECLARE @factor_inferior DECIMAL(14,4);
    DECLARE @nombre_inferior NVARCHAR(100);
    DECLARE @abrev_base VARCHAR(20);

    SELECT @abrev_base = ub.abreviatura
    FROM dbo.almacen_productos p
    INNER JOIN dbo.sunat_unidades_medida ub ON ub.id = p.unidad_base_id
    WHERE p.id = @producto_id;

    SELECT TOP 1
        @inferior_id = pu.id,
        @nivel_inferior = pu.nivel_orden,
        @factor_inferior = pu.factor_conversion,
        @nombre_inferior = um.nombre
    FROM dbo.almacen_producto_unidades pu
    INNER JOIN dbo.sunat_unidades_medida um ON um.id = pu.unidad_medida_id
    WHERE pu.producto_id = @producto_id AND pu.activo = 1
    ORDER BY pu.nivel_orden DESC;

    -- 2. Validación matemática de consistencia (múltiplo entero exacto del nivel inmediato inferior)
    DECLARE @validacion_consistencia NVARCHAR(400) = dbo.fn_almacen_validar_consistencia_base(
        @equivalencia_unidad_base,
        @factor_inferior,
        @nombre_inferior,
        @abrev_base
    );
    IF @validacion_consistencia <> N'OK'
        THROW 51047, @validacion_consistencia, 1;

    DECLARE @nuevo_nivel INT = @nivel_inferior + 1;
    DECLARE @cantidad_por_inferior DECIMAL(14,4) = ROUND(@equivalencia_unidad_base / @factor_inferior, 4);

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

        IF EXISTS (
            SELECT 1 FROM dbo.almacen_producto_unidades
            WHERE producto_id = @producto_id AND unidad_medida_id = @unidad_medida_id AND activo = 0
        )
        BEGIN
            UPDATE dbo.almacen_producto_unidades
            SET nivel_orden = @nuevo_nivel,
                unidad_inferior_id = @inferior_id,
                cantidad_por_inferior = @cantidad_por_inferior,
                factor_conversion = @equivalencia_unidad_base,
                es_unidad_base = 0,
                es_unidad_compra = ISNULL(@es_unidad_compra, 0),
                es_unidad_venta = 0,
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
                @cantidad_por_inferior, @equivalencia_unidad_base,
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

-- ==============================================================================
-- 3. SP ACTUALIZAR CONVERSIÓN EXPRESADA EN UNIDAD BASE (CONSISTENCIA INFERIOR Y SUPERIOR)
-- ==============================================================================

CREATE OR ALTER PROCEDURE dbo.sp_almacen_actualizar_conversion
    @producto_id                INT,
    @conversion_id              INT,
    @equivalencia_unidad_base   DECIMAL(14,4),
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

    DECLARE @es_base BIT, @nivel INT, @inferior_id INT, @nombre_actual NVARCHAR(100);
    SELECT
        @es_base = pu.es_unidad_base,
        @nivel = pu.nivel_orden,
        @inferior_id = pu.unidad_inferior_id,
        @nombre_actual = um.nombre
    FROM dbo.almacen_producto_unidades pu
    INNER JOIN dbo.sunat_unidades_medida um ON um.id = pu.unidad_medida_id
    WHERE pu.id = @conversion_id AND pu.producto_id = @producto_id AND pu.activo = 1;

    IF @es_base IS NULL
        THROW 51043, N'La conversión solicitada no existe para este producto.', 1;

    IF @es_base = 1
        THROW 51043, N'No puede modificar la equivalencia de la unidad mínima base (siempre es 1).', 1;

    IF @precio_compra_ref IS NOT NULL AND @precio_compra_ref < 0
        THROW 51009, N'El precio referencial de compra no puede ser negativo.', 1;

    SET @codigo_barras_presentacion = NULLIF(LTRIM(RTRIM(ISNULL(@codigo_barras_presentacion, ''))), '');

    DECLARE @abrev_base VARCHAR(20);
    SELECT @abrev_base = ub.abreviatura
    FROM dbo.almacen_productos p
    INNER JOIN dbo.sunat_unidades_medida ub ON ub.id = p.unidad_base_id
    WHERE p.id = @producto_id;

    -- 1. Validar consistencia contra el nivel inmediato INFERIOR
    DECLARE @factor_inferior DECIMAL(14,4), @nombre_inferior NVARCHAR(100);
    SELECT
        @factor_inferior = pu.factor_conversion,
        @nombre_inferior = um.nombre
    FROM dbo.almacen_producto_unidades pu
    INNER JOIN dbo.sunat_unidades_medida um ON um.id = pu.unidad_medida_id
    WHERE pu.id = @inferior_id AND pu.activo = 1;

    DECLARE @val_inf NVARCHAR(400) = dbo.fn_almacen_validar_consistencia_base(
        @equivalencia_unidad_base,
        @factor_inferior,
        @nombre_inferior,
        @abrev_base
    );
    IF @val_inf <> N'OK'
        THROW 51047, @val_inf, 1;

    -- 2. Validar consistencia contra el nivel inmediato SUPERIOR (si existe)
    DECLARE @superior_id INT = NULL, @factor_superior DECIMAL(14,4) = NULL, @nombre_superior NVARCHAR(100) = NULL;
    SELECT TOP 1
        @superior_id = pu.id,
        @factor_superior = pu.factor_conversion,
        @nombre_superior = um.nombre
    FROM dbo.almacen_producto_unidades pu
    INNER JOIN dbo.sunat_unidades_medida um ON um.id = pu.unidad_medida_id
    WHERE pu.producto_id = @producto_id
      AND pu.activo = 1
      AND pu.nivel_orden = (@nivel + 1);

    IF @superior_id IS NOT NULL
    BEGIN
        DECLARE @val_sup NVARCHAR(400) = dbo.fn_almacen_validar_consistencia_base(
            @factor_superior,
            @equivalencia_unidad_base,
            @nombre_actual,
            @abrev_base
        );
        IF @val_sup <> N'OK'
        BEGIN
            DECLARE @msg_sup NVARCHAR(450) = N'No puede cambiar ' + @nombre_actual + N' a '
                + FORMAT(@equivalencia_unidad_base, '0.####') + N' ' + @abrev_base
                + N' porque rompe la consistencia con el nivel superior ' + @nombre_superior
                + N' (' + FORMAT(@factor_superior, '0.####') + N' ' + @abrev_base
                + N'), que debe ser múltiplo entero exacto del nivel inferior.';
            THROW 51048, @msg_sup, 1;
        END
    END

    DECLARE @cant_por_inf DECIMAL(14,4) = ROUND(@equivalencia_unidad_base / @factor_inferior, 4);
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
        SET factor_conversion = @equivalencia_unidad_base,
            cantidad_por_inferior = @cant_por_inf,
            es_unidad_compra = ISNULL(@es_unidad_compra, 0),
            precio_compra_ref = @precio_compra_ref,
            codigo_barras_presentacion = @codigo_barras_presentacion,
            updated_at = GETDATE()
        WHERE id = @conversion_id;

        -- Actualizar cantidad_por_inferior del nivel superior inmediato si existe (su equivalencia base se mantiene consistente)
        IF @superior_id IS NOT NULL
        BEGIN
            UPDATE dbo.almacen_producto_unidades
            SET cantidad_por_inferior = ROUND(@factor_superior / @equivalencia_unidad_base, 4),
                updated_at = GETDATE()
            WHERE id = @superior_id;
        END

        IF NOT EXISTS (
            SELECT 1 FROM dbo.almacen_producto_unidades
            WHERE producto_id = @producto_id AND activo = 1 AND es_unidad_compra = 1
        )
        BEGIN
            UPDATE dbo.almacen_producto_unidades
            SET es_unidad_compra = 1, updated_at = GETDATE()
            WHERE producto_id = @producto_id AND activo = 1 AND es_unidad_base = 1;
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

PRINT 'Migración 039_almacen_conversiones_en_unidad_base aplicada correctamente en DBCIPBeneficios.';
GO
