-- ==============================================================================
-- MIGRACIÓN 040: Catálogo 03 SUNAT Completo (68 códigos UN/ECE Rec. 20),
--                Salida en Cualquier Unidad Definida y Control Estricto Anti-Duplicados
-- Base de datos: DBCIPBeneficios (SQL Server)
-- Cambios clave:
--   1. Precarga los 68 códigos oficiales del Catálogo N.º 03 de SUNAT (UN/ECE Rec. 20)
--      con restricción de unicidad por código y nombre (sin creación manual).
--   2. Habilita salidas/ventas/consumos/transferencias en CUALQUIER unidad definida
--      del producto (retira CK_almacen_pu_venta_solo_base), manteniendo la conversión
--      automática a unidad base para control y descuento de stock.
--   3. Refuerza la restricción de NO duplicidad de unidad de medida por producto
--      (THROW 51049) además de orden ascendente (51041) y consistencia de múltiplos (51047/51048).
--   4. Agrega SP dbo.sp_almacen_calcular_impacto_stock para entradas y salidas en cualquier unidad.
-- Idempotente: puede ejecutarse múltiples veces sin error.
-- ==============================================================================

USE DBCIPBeneficios;
GO

SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

-- ==============================================================================
-- 1. ACTUALIZAR CONSTRAINTS PARA SOPORTAR TODAS LAS FAMILIAS SUNAT Y SALIDA MULTI-UNIDAD
-- ==============================================================================

-- Ampliar familias SUNAT oficiales
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_sunat_unidades_medida_familia')
BEGIN
    ALTER TABLE dbo.sunat_unidades_medida DROP CONSTRAINT CK_sunat_unidades_medida_familia;
END
GO

ALTER TABLE dbo.sunat_unidades_medida ADD
    CONSTRAINT CK_sunat_unidades_medida_familia
        CHECK (familia IN ('CONTEO', 'MASA', 'VOLUMEN', 'LONGITUD', 'AREA', 'TIEMPO', 'ENERGIA', 'SERVICIO'));
GO

-- Habilitar salida/venta en cualquier unidad registrada del producto (retirar bloqueo solo-base)
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_almacen_pu_venta_solo_base')
BEGIN
    ALTER TABLE dbo.almacen_producto_unidades DROP CONSTRAINT CK_almacen_pu_venta_solo_base;
END
GO

-- ==============================================================================
-- 2. SEMILLA COMPLETA: 68 CÓDIGOS OFICIALES DEL CATÁLOGO N.º 03 SUNAT (UN/ECE REC. 20)
-- ==============================================================================

;WITH SunatCat03 AS (
    -- CONTEO / EMPAQUES (Nivel 1 = mínima, Nivel 2 = empaque primario, Nivel 3 = secundario, Nivel 4 = terciario/mayorista)
    SELECT 'NIU' AS codigo_sunat, N'UNIDAD (BIENES)'           AS nombre, 'UND' AS abreviatura, CAST(0 AS BIT) AS permite_decimales, 'CONTEO'   AS familia, 1 AS nivel_jerarquia, CAST(1 AS BIT) AS es_unidad_minima UNION ALL
    SELECT 'C62',                 N'PIEZAS',                              'PZA',                0,                                   'CONTEO',             1,                     1 UNION ALL
    SELECT 'PR',                  N'PAR',                                 'PAR',                0,                                   'CONTEO',             1,                     1 UNION ALL
    SELECT 'BO',                  N'BOTELLAS',                            'BOT',                0,                                   'CONTEO',             1,                     1 UNION ALL
    SELECT 'CA',                  N'LATAS',                               'LAT',                0,                                   'CONTEO',             1,                     1 UNION ALL
    SELECT 'LEF',                 N'HOJA',                                'HOJ',                0,                                   'CONTEO',             1,                     1 UNION ALL
    SELECT 'PG',                  N'PLACAS',                              'PLC',                0,                                   'CONTEO',             1,                     1 UNION ALL
    SELECT 'ST',                  N'PLIEGO',                              'PLG',                0,                                   'CONTEO',             1,                     1 UNION ALL
    SELECT 'TU',                  N'TUBOS',                               'TUB',                0,                                   'CONTEO',             1,                     1 UNION ALL

    SELECT 'PK',                  N'PAQUETE',                             'PAQ',                0,                                   'CONTEO',             2,                     0 UNION ALL
    SELECT 'BG',                  N'BOLSA',                               'BOL',                0,                                   'CONTEO',             2,                     0 UNION ALL
    SELECT 'DZN',                 N'DOCENA',                              'DOC',                0,                                   'CONTEO',             2,                     0 UNION ALL
    SELECT 'SET',                 N'JUEGO',                               'JGO',                0,                                   'CONTEO',             2,                     0 UNION ALL
    SELECT 'KT',                  N'KIT',                                 'KIT',                0,                                   'CONTEO',             2,                     0 UNION ALL
    SELECT 'BJ',                  N'BALDE',                               'BLD',                0,                                   'CONTEO',             2,                     0 UNION ALL
    SELECT '4A',                  N'BOBINAS',                             'BOB',                0,                                   'CONTEO',             2,                     0 UNION ALL
    SELECT 'CJ',                  N'CONOS',                               'CON',                0,                                   'CONTEO',             2,                     0 UNION ALL
    SELECT 'RM',                  N'RESMA',                               'RES',                0,                                   'CONTEO',             2,                     0 UNION ALL

    SELECT 'BX',                  N'CAJA',                                'CAJ',                0,                                   'CONTEO',             3,                     0 UNION ALL
    SELECT 'CEN',                 N'CIENTO DE UNIDADES',                  'CTO',                0,                                   'CONTEO',             3,                     0 UNION ALL
    SELECT 'CY',                  N'CILINDRO',                            'CIL',                0,                                   'CONTEO',             3,                     0 UNION ALL
    SELECT 'GRO',                 N'GRUESA',                              'GRS',                0,                                   'CONTEO',             3,                     0 UNION ALL
    SELECT 'DR',                  N'TAMBOR',                              'TMB',                0,                                   'CONTEO',             3,                     0 UNION ALL

    SELECT 'CT',                  N'CARTONES',                            'CRT',                0,                                   'CONTEO',             4,                     0 UNION ALL
    SELECT 'BE',                  N'FARDO',                               'FAR',                0,                                   'CONTEO',             4,                     0 UNION ALL
    SELECT 'MLL',                 N'MILLARES',                            'MLL',                0,                                   'CONTEO',             4,                     0 UNION ALL
    SELECT 'PF',                  N'PALETAS',                             'PLT',                0,                                   'CONTEO',             4,                     0 UNION ALL
    SELECT 'DZP',                 N'DOCENA POR 10**6',                    'DZ6',                0,                                   'CONTEO',             4,                     0 UNION ALL
    SELECT 'UM',                  N'MILLÓN DE UNIDADES',                  'MMU',                0,                                   'CONTEO',             4,                     0 UNION ALL

    -- MASA (Nivel 1: MGM, GRM -> Nivel 2: ONZ, LBR, KGM -> Nivel 3: STN, LTN, TNE)
    SELECT 'MGM',                 N'MILIGRAMOS',                          'MG',                 1,                                   'MASA',               1,                     1 UNION ALL
    SELECT 'GRM',                 N'GRAMO',                               'GR',                 1,                                   'MASA',               1,                     1 UNION ALL
    SELECT 'ONZ',                 N'ONZAS',                               'OZ',                 1,                                   'MASA',               2,                     0 UNION ALL
    SELECT 'LBR',                 N'LIBRAS',                              'LB',                 1,                                   'MASA',               2,                     0 UNION ALL
    SELECT 'KGM',                 N'KILOGRAMO',                           'KG',                 1,                                   'MASA',               2,                     0 UNION ALL
    SELECT 'STN',                 N'TONELADA CORTA',                      'TC',                 1,                                   'MASA',               3,                     0 UNION ALL
    SELECT 'LTN',                 N'TONELADA LARGA',                      'TL',                 1,                                   'MASA',               3,                     0 UNION ALL
    SELECT 'TNE',                 N'TONELADAS',                           'TON',                1,                                   'MASA',               3,                     0 UNION ALL

    -- VOLUMEN (Nivel 1: MMQ, CMQ, MLT -> Nivel 2: LTR -> Nivel 3: GLL, GLI, HLT, BLL, FTQ, MTQ)
    SELECT 'MMQ',                 N'MILÍMETRO CÚBICO',                    'MM3',                1,                                   'VOLUMEN',            1,                     1 UNION ALL
    SELECT 'CMQ',                 N'CENTÍMETRO CÚBICO',                   'CM3',                1,                                   'VOLUMEN',            1,                     1 UNION ALL
    SELECT 'MLT',                 N'MILILITRO',                           'ML',                 1,                                   'VOLUMEN',            1,                     1 UNION ALL
    SELECT 'LTR',                 N'LITRO',                               'LT',                 1,                                   'VOLUMEN',            2,                     0 UNION ALL
    SELECT 'GLL',                 N'US GALÓN (3,7843 L)',                 'GAL',                1,                                   'VOLUMEN',            3,                     0 UNION ALL
    SELECT 'GLI',                 N'GALÓN INGLÉS (4,545956 L)',           'GLI',                1,                                   'VOLUMEN',            3,                     0 UNION ALL
    SELECT 'HLT',                 N'HECTOLITRO',                          'HL',                 1,                                   'VOLUMEN',            3,                     0 UNION ALL
    SELECT 'BLL',                 N'BARRILES',                            'BAR',                1,                                   'VOLUMEN',            3,                     0 UNION ALL
    SELECT 'FTQ',                 N'PIES CÚBICOS',                        'FT3',                1,                                   'VOLUMEN',            3,                     0 UNION ALL
    SELECT 'MTQ',                 N'METRO CÚBICO',                        'M3',                 1,                                   'VOLUMEN',            3,                     0 UNION ALL

    -- LONGITUD (Nivel 1: MMT, CMT -> Nivel 2: INH, FOT, YRD, MTR -> Nivel 3: KTM)
    SELECT 'MMT',                 N'MILÍMETRO',                           'MM',                 1,                                   'LONGITUD',           1,                     1 UNION ALL
    SELECT 'CMT',                 N'CENTÍMETRO LINEAL',                   'CM',                 1,                                   'LONGITUD',           1,                     1 UNION ALL
    SELECT 'INH',                 N'PULGADAS',                            'IN',                 1,                                   'LONGITUD',           2,                     0 UNION ALL
    SELECT 'FOT',                 N'PIES',                                'FT',                 1,                                   'LONGITUD',           2,                     0 UNION ALL
    SELECT 'YRD',                 N'YARDA',                               'YD',                 1,                                   'LONGITUD',           2,                     0 UNION ALL
    SELECT 'MTR',                 N'METRO',                               'MT',                 1,                                   'LONGITUD',           2,                     0 UNION ALL
    SELECT 'KTM',                 N'KILÓMETRO',                           'KM',                 1,                                   'LONGITUD',           3,                     0 UNION ALL

    -- ÁREA (Nivel 1: MMK, CMK -> Nivel 2: FTK, YDK, MTK)
    SELECT 'MMK',                 N'MILÍMETRO CUADRADO',                  'MM2',                1,                                   'AREA',               1,                     1 UNION ALL
    SELECT 'CMK',                 N'CENTÍMETRO CUADRADO',                 'CM2',                1,                                   'AREA',               1,                     1 UNION ALL
    SELECT 'FTK',                 N'PIES CUADRADOS',                      'FT2',                1,                                   'AREA',               2,                     0 UNION ALL
    SELECT 'YDK',                 N'YARDA CUADRADA',                      'YD2',                1,                                   'AREA',               2,                     0 UNION ALL
    SELECT 'MTK',                 N'METRO CUADRADO',                      'M2',                 1,                                   'AREA',               2,                     0 UNION ALL

    -- TIEMPO (Nivel 1: HUR -> Nivel 2: DAY -> Nivel 3: WEE -> Nivel 4: MON -> Nivel 5: ANN)
    SELECT 'HUR',                 N'HORA',                                'HR',                 1,                                   'TIEMPO',             1,                     1 UNION ALL
    SELECT 'DAY',                 N'DÍA',                                 'DIA',                1,                                   'TIEMPO',             2,                     0 UNION ALL
    SELECT 'WEE',                 N'SEMANA',                              'SEM',                1,                                   'TIEMPO',             3,                     0 UNION ALL
    SELECT 'MON',                 N'MES',                                 'MES',                1,                                   'TIEMPO',             4,                     0 UNION ALL
    SELECT 'ANN',                 N'AÑO',                                 'ANO',                1,                                   'TIEMPO',             5,                     0 UNION ALL

    -- ENERGÍA (Nivel 1: WHR -> Nivel 2: KWH -> Nivel 3: MWH)
    SELECT 'WHR',                 N'VATIO HORA',                          'WH',                 1,                                   'ENERGIA',            1,                     1 UNION ALL
    SELECT 'KWH',                 N'KILOVATIO HORA',                      'KWH',                1,                                   'ENERGIA',            2,                     0 UNION ALL
    SELECT 'MWH',                 N'MEGAWATT HORA',                       'MWH',                1,                                   'ENERGIA',            3,                     0 UNION ALL

    -- SERVICIOS (Nivel 1: ZZ)
    SELECT 'ZZ',                  N'UNIDAD (SERVICIOS)',                  'SRV',                0,                                   'SERVICIO',           1,                     1
)
MERGE dbo.sunat_unidades_medida AS target
USING SunatCat03 AS src
ON target.codigo_sunat = src.codigo_sunat
WHEN MATCHED THEN
    UPDATE SET
        target.nombre            = src.nombre,
        target.abreviatura       = src.abreviatura,
        target.permite_decimales = src.permite_decimales,
        target.familia           = src.familia,
        target.nivel_jerarquia   = src.nivel_jerarquia,
        target.es_unidad_minima  = src.es_unidad_minima,
        target.activo            = 1,
        target.updated_at        = GETDATE()
WHEN NOT MATCHED BY TARGET THEN
    INSERT (codigo_sunat, nombre, abreviatura, permite_decimales, familia, nivel_jerarquia, es_unidad_minima, activo)
    VALUES (src.codigo_sunat, src.nombre, src.abreviatura, src.permite_decimales, src.familia, src.nivel_jerarquia, src.es_unidad_minima, 1);

-- Desactivar códigos provisionales fuera de los 68 oficiales de SUNAT Catálogo 03 (si no están en uso)
UPDATE dbo.sunat_unidades_medida
SET activo = 0, updated_at = GETDATE()
WHERE codigo_sunat IN ('ROL', 'BL', 'MIL', 'PA', 'TUB', 'KMT')
  AND NOT EXISTS (SELECT 1 FROM dbo.almacen_productos p WHERE p.unidad_base_id = dbo.sunat_unidades_medida.id)
  AND NOT EXISTS (SELECT 1 FROM dbo.almacen_producto_unidades pu WHERE pu.unidad_medida_id = dbo.sunat_unidades_medida.id);
GO

-- Garantizar unicidad de nombre en unidades activas del catálogo SUNAT (evita duplicados semánticos)
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_sunat_unidades_medida_nombre_activo' AND object_id = OBJECT_ID('dbo.sunat_unidades_medida'))
BEGIN
    CREATE UNIQUE INDEX UX_sunat_unidades_medida_nombre_activo
        ON dbo.sunat_unidades_medida (nombre)
        WHERE activo = 1;
END
GO

-- ==============================================================================
-- 3. ACTUALIZAR VALIDACIÓN ANTI-DUPLICADOS Y CONVERSIONES CON SALIDA MULTI-UNIDAD
-- ==============================================================================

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
    DECLARE @um_codigo VARCHAR(10);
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
        @um_codigo = codigo_sunat,
        @um_activa = activo
    FROM dbo.sunat_unidades_medida
    WHERE id = @unidad_medida_id;

    IF @um_familia IS NULL OR @um_activa = 0
        RETURN N'La unidad de medida SUNAT seleccionada no existe en el Catálogo 03 oficial o está inactiva.';

    -- Regla explícita anti-duplicados por producto (antes de validar nivel)
    IF EXISTS (
        SELECT 1 FROM dbo.almacen_producto_unidades
        WHERE producto_id = @producto_id AND unidad_medida_id = @unidad_medida_id AND activo = 1
    )
        RETURN N'DUPLICADO: La unidad ' + @um_codigo + N' (' + @um_nombre + N') ya está registrada en las conversiones de este producto. No se permite repetir unidades.';

    IF @um_familia <> @familia_base
        RETURN N'La unidad seleccionada pertenece a una familia incompatible (' + @um_familia + N') con la unidad mínima del producto (' + @familia_base + N').';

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

-- SP Agregar Conversión (ahora soporta es_unidad_venta y precio_venta_ref + rechazo explícito 51049 para duplicados)
CREATE OR ALTER PROCEDURE dbo.sp_almacen_agregar_conversion
    @producto_id                INT,
    @unidad_medida_id           INT,
    @equivalencia_unidad_base   DECIMAL(14,4),
    @es_unidad_compra           BIT = 0,
    @es_unidad_venta            BIT = 0,
    @precio_compra_ref          DECIMAL(12,2) = NULL,
    @precio_venta_ref           DECIMAL(12,2) = NULL,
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

    IF (@precio_compra_ref IS NOT NULL AND @precio_compra_ref < 0) OR (@precio_venta_ref IS NOT NULL AND @precio_venta_ref < 0)
        THROW 51009, N'Los precios referenciales no pueden ser negativos.', 1;

    SET @codigo_barras_presentacion = NULLIF(LTRIM(RTRIM(ISNULL(@codigo_barras_presentacion, ''))), '');

    -- Validación de no duplicidad y orden ascendente
    DECLARE @validacion_nivel NVARCHAR(300) = dbo.fn_almacen_validar_siguiente_conversion(@producto_id, @unidad_medida_id);
    IF @validacion_nivel LIKE N'DUPLICADO:%'
        THROW 51049, @validacion_nivel, 1;
    IF @validacion_nivel <> N'OK'
        THROW 51041, @validacion_nivel, 1;

    DECLARE @inferior_id INT, @nivel_inferior INT, @factor_inferior DECIMAL(14,4), @nombre_inferior NVARCHAR(100), @abrev_base VARCHAR(20);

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

    -- Validación matemática de consistencia (múltiplo entero exacto del nivel inmediato inferior)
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

        IF @es_unidad_venta = 1
        BEGIN
            UPDATE dbo.almacen_producto_unidades
            SET es_unidad_venta = 0, updated_at = GETDATE()
            WHERE producto_id = @producto_id AND activo = 1 AND es_unidad_venta = 1;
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
                es_unidad_venta = ISNULL(@es_unidad_venta, 0),
                precio_compra_ref = @precio_compra_ref,
                precio_venta_ref = @precio_venta_ref,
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
                0, ISNULL(@es_unidad_compra, 0), ISNULL(@es_unidad_venta, 0),
                @precio_compra_ref, @precio_venta_ref, @codigo_barras_presentacion, 1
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

-- SP Actualizar Conversión (soporta también es_unidad_venta y precio_venta_ref)
CREATE OR ALTER PROCEDURE dbo.sp_almacen_actualizar_conversion
    @producto_id                INT,
    @conversion_id              INT,
    @equivalencia_unidad_base   DECIMAL(14,4),
    @es_unidad_compra           BIT = 0,
    @es_unidad_venta            BIT = 0,
    @precio_compra_ref          DECIMAL(12,2) = NULL,
    @precio_venta_ref           DECIMAL(12,2) = NULL,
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

    IF (@precio_compra_ref IS NOT NULL AND @precio_compra_ref < 0) OR (@precio_venta_ref IS NOT NULL AND @precio_venta_ref < 0)
        THROW 51009, N'Los precios referenciales no pueden ser negativos.', 1;

    SET @codigo_barras_presentacion = NULLIF(LTRIM(RTRIM(ISNULL(@codigo_barras_presentacion, ''))), '');

    DECLARE @abrev_base VARCHAR(20);
    SELECT @abrev_base = ub.abreviatura
    FROM dbo.almacen_productos p
    INNER JOIN dbo.sunat_unidades_medida ub ON ub.id = p.unidad_base_id
    WHERE p.id = @producto_id;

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

        IF @es_unidad_venta = 1
        BEGIN
            UPDATE dbo.almacen_producto_unidades
            SET es_unidad_venta = 0, updated_at = GETDATE()
            WHERE producto_id = @producto_id AND activo = 1 AND id <> @conversion_id;
        END

        UPDATE dbo.almacen_producto_unidades
        SET factor_conversion = @equivalencia_unidad_base,
            cantidad_por_inferior = @cant_por_inf,
            es_unidad_compra = ISNULL(@es_unidad_compra, 0),
            es_unidad_venta = ISNULL(@es_unidad_venta, 0),
            precio_compra_ref = @precio_compra_ref,
            precio_venta_ref = @precio_venta_ref,
            codigo_barras_presentacion = @codigo_barras_presentacion,
            updated_at = GETDATE()
        WHERE id = @conversion_id;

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

        IF NOT EXISTS (
            SELECT 1 FROM dbo.almacen_producto_unidades
            WHERE producto_id = @producto_id AND activo = 1 AND es_unidad_venta = 1
        )
        BEGIN
            UPDATE dbo.almacen_producto_unidades
            SET es_unidad_venta = 1, updated_at = GETDATE()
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

-- SP Eliminar Conversión: si era unidad de venta predeterminada, regresa a la unidad base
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

    DECLARE @nivel INT, @es_base BIT, @era_compra BIT, @era_venta BIT;
    SELECT
        @nivel = nivel_orden,
        @es_base = es_unidad_base,
        @era_compra = es_unidad_compra,
        @era_venta = es_unidad_venta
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
            es_unidad_venta = 0,
            updated_at = GETDATE()
        WHERE id = @conversion_id;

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

        IF @era_venta = 1
        BEGIN
            UPDATE dbo.almacen_producto_unidades
            SET es_unidad_venta = 1, updated_at = GETDATE()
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

-- SP Actualizar Producto: ahora permite elegir tanto unidad_compra_id como unidad_venta_id entre las configuradas
CREATE OR ALTER PROCEDURE dbo.sp_almacen_actualizar_producto
    @producto_id       INT,
    @nombre            NVARCHAR(200),
    @descripcion       NVARCHAR(1000) = NULL,
    @categoria_id      INT,
    @unidad_base_id    INT,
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

    IF LEN(@nombre) < 2
        THROW 51001, N'El nombre del producto es obligatorio y debe tener al menos 2 caracteres.', 1;

    IF @stock_minimo < 0
        THROW 51002, N'El stock mínimo no puede ser negativo.', 1;

    IF (@precio_compra_ref IS NOT NULL AND @precio_compra_ref < 0) OR (@precio_venta_ref IS NOT NULL AND @precio_venta_ref < 0)
        THROW 51009, N'Los precios referenciales no pueden ser negativos.', 1;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_categorias WHERE id = @categoria_id AND activo = 1)
        THROW 51003, N'La categoría seleccionada no existe o se encuentra inactiva.', 1;

    DECLARE @unidad_base_actual INT = (SELECT unidad_base_id FROM dbo.almacen_productos WHERE id = @producto_id);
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

-- SP Calcular Impacto de Stock (Entrada o Salida en CUALQUIER unidad definida -> conversión automática a unidad base)
CREATE OR ALTER PROCEDURE dbo.sp_almacen_calcular_impacto_stock
    @producto_id     INT,
    @tipo_movimiento VARCHAR(20), -- 'ENTRADA' | 'SALIDA'
    @cantidad        DECIMAL(14,4),
    @unidad_id       INT
AS
BEGIN
    SET NOCOUNT ON;

    SET @tipo_movimiento = UPPER(LTRIM(RTRIM(ISNULL(@tipo_movimiento, 'SALIDA'))));

    IF @tipo_movimiento NOT IN ('ENTRADA', 'SALIDA')
        THROW 51033, N'El tipo de movimiento debe ser ENTRADA o SALIDA.', 1;

    IF @cantidad IS NULL OR @cantidad <= 0
        THROW 51030, N'La cantidad del movimiento debe ser mayor a cero.', 1;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_productos WHERE id = @producto_id)
        THROW 51020, N'El producto solicitado no existe.', 1;

    DECLARE @factor DECIMAL(14,4);
    SELECT @factor = factor_conversion
    FROM dbo.almacen_producto_unidades
    WHERE producto_id = @producto_id AND unidad_medida_id = @unidad_id AND activo = 1;

    IF @factor IS NULL
        THROW 51031, N'La unidad de medida seleccionada no está registrada en las conversiones de este producto.', 1;

    DECLARE @cantidad_base DECIMAL(18,4) = dbo.fn_almacen_convertir_a_unidad_minima(@producto_id, @cantidad, @unidad_id);
    DECLARE @variacion_stock DECIMAL(18,4) = CASE WHEN @tipo_movimiento = 'ENTRADA' THEN @cantidad_base ELSE -@cantidad_base END;

    SELECT
        p.id AS producto_id,
        p.codigo AS producto_codigo,
        p.nombre AS producto_nombre,
        @tipo_movimiento AS tipo_movimiento,
        @cantidad AS cantidad_movimiento,
        um.id AS unidad_id,
        um.codigo_sunat AS unidad_codigo,
        um.nombre AS unidad_nombre,
        um.abreviatura AS unidad_abreviatura,
        @factor AS factor_a_unidad_base,
        @cantidad_base AS cantidad_en_unidad_base,
        @variacion_stock AS variacion_stock_base,
        ub.codigo_sunat AS unidad_base_codigo,
        ub.nombre AS unidad_base_nombre,
        ub.abreviatura AS unidad_base_abreviatura
    FROM dbo.almacen_productos p
    INNER JOIN dbo.sunat_unidades_medida ub ON ub.id = p.unidad_base_id
    INNER JOIN dbo.sunat_unidades_medida um ON um.id = @unidad_id
    WHERE p.id = @producto_id;
END
GO

-- Actualizar listado de catálogos ordenando todas las 8 familias SUNAT limpiamente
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
                    WHEN 'AREA'     THEN 5
                    WHEN 'TIEMPO'   THEN 6
                    WHEN 'ENERGIA'  THEN 7
                    WHEN 'SERVICIO' THEN 8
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

DECLARE @total_sunat INT = (SELECT COUNT(1) FROM dbo.sunat_unidades_medida WHERE activo = 1);
PRINT 'Migración 040 aplicada correctamente. Total códigos oficiales SUNAT Catálogo 03 activos: ' + CAST(@total_sunat AS VARCHAR(10));
GO
