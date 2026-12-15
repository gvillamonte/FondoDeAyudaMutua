-- ==============================================================================
-- Migración 054: Modo simplificado para Ingreso "Compra rápida" (solo Observación)
-- ==============================================================================
-- Regla de negocio:
--   Cuando tipo_ingreso.codigo = 'COMPRA_RAPIDA':
--     * No exige origen/proveedor, documento, motivo sin documento ni adjuntos.
--     * Normaliza internamente origen_ingreso_id a 'OTRO' (si viene NULL o requiere entidad),
--       llego_documento = 0 y campos documentales/entidad en NULL.
--     * Exige únicamente registrar una Observación (mínimo 3 caracteres) para confirmar.
--   Para los demás tipos (CON_DOCUMENTO, OTRO) se conservan todas las validaciones previas.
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
                @observaciones NVARCHAR(1000),
                @requiere_documento BIT, @requiere_entidad BIT,
                @tipo_codigo VARCHAR(30), @tipo_nombre NVARCHAR(120), @origen_nombre NVARCHAR(120);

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
            @observaciones = i.observaciones,
            @requiere_documento = ti.requiere_documento,
            @tipo_codigo = ti.codigo,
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

        IF @tipo_codigo = 'COMPRA_RAPIDA'
        BEGIN
            IF LEN(LTRIM(RTRIM(ISNULL(@observaciones, '')))) < 3
                THROW 51110, N'Para confirmar una compra rápida debe registrar una observación (mínimo 3 caracteres).', 1;
        END
        ELSE
        BEGIN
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
        END

        DECLARE @usuario_uid INT = TRY_CONVERT(INT, @usuario_id);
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

            DECLARE @obs_kardex NVARCHAR(1000);
            IF @tipo_codigo = 'COMPRA_RAPIDA'
            BEGIN
                SET @obs_kardex = N'Ingreso ' + @codigo_ingreso + N' (Compra rápida)';
                IF LEN(LTRIM(RTRIM(ISNULL(@observaciones, '')))) > 0
                    SET @obs_kardex = LEFT(@obs_kardex + N' — ' + LTRIM(RTRIM(@observaciones)), 1000);
            END
            ELSE
            BEGIN
                SET @obs_kardex = N'Ingreso ' + @codigo_ingreso + N' (' + @tipo_nombre + N' / ' + @origen_nombre + N')';
                IF LEN(LTRIM(RTRIM(ISNULL(@numero_documento, '')))) > 0
                    SET @obs_kardex = @obs_kardex + N' Doc: ' + LTRIM(RTRIM(@numero_documento));
            END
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
    @origen_ingreso_id        INT = NULL,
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

    DECLARE @tipo_codigo VARCHAR(30);
    SELECT @tipo_codigo = codigo
    FROM dbo.almacen_tipos_ingreso
    WHERE id = @tipo_ingreso_id AND activo = 1;

    IF @tipo_codigo IS NULL
        THROW 51101, N'El tipo de ingreso seleccionado no existe o está inactivo.', 1;

    IF @tipo_codigo = 'COMPRA_RAPIDA'
    BEGIN
        -- Para Compra rápida se asigna internamente origen OTRO (o el primero sin entidad obligatoria)
        IF @origen_ingreso_id IS NULL
           OR NOT EXISTS (SELECT 1 FROM dbo.almacen_origenes_ingreso WHERE id = @origen_ingreso_id AND activo = 1 AND requiere_entidad = 0)
        BEGIN
            SELECT TOP 1 @origen_ingreso_id = id
            FROM dbo.almacen_origenes_ingreso
            WHERE activo = 1
            ORDER BY CASE WHEN codigo = 'OTRO' THEN 0 WHEN requiere_entidad = 0 THEN 1 ELSE 2 END, id ASC;
        END
    END

    IF @origen_ingreso_id IS NULL
       OR NOT EXISTS (SELECT 1 FROM dbo.almacen_origenes_ingreso WHERE id = @origen_ingreso_id AND activo = 1)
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

    DECLARE @creador_uid INT = TRY_CONVERT(INT, @usuario_id);
    IF @creador_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE id = @creador_uid)
        SET @creador_uid = NULL;

    DECLARE @receptor_uid INT = TRY_CONVERT(INT, ISNULL(NULLIF(LTRIM(RTRIM(@recibido_por)), ''), @usuario_id));
    IF @receptor_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE id = @receptor_uid AND activo = 1)
        THROW 51103, N'El usuario receptor seleccionado no existe o está inactivo.', 1;

    SET @entidad_origen = NULLIF(LTRIM(RTRIM(ISNULL(@entidad_origen, ''))), '');
    SET @entidad_documento = NULLIF(LTRIM(RTRIM(ISNULL(@entidad_documento, ''))), '');
    SET @tipo_documento = NULLIF(UPPER(LTRIM(RTRIM(ISNULL(@tipo_documento, '')))), '');
    SET @numero_documento = NULLIF(LTRIM(RTRIM(ISNULL(@numero_documento, ''))), '');
    SET @motivo_sin_documento = NULLIF(LTRIM(RTRIM(ISNULL(@motivo_sin_documento, ''))), '');
    SET @observaciones = NULLIF(LTRIM(RTRIM(ISNULL(@observaciones, ''))), '');

    IF @tipo_codigo = 'COMPRA_RAPIDA'
    BEGIN
        SET @entidad_origen = NULL;
        SET @entidad_documento = NULL;
        SET @tipo_documento = NULL;
        SET @numero_documento = NULL;
        SET @llego_documento = 0;
        SET @motivo_sin_documento = NULL;
        SET @adjuntos_json = NULL;

        IF @observaciones IS NOT NULL AND LEN(@observaciones) < 3
            THROW 51110, N'La observación de la compra rápida debe tener al menos 3 caracteres.', 1;
    END
    ELSE
    BEGIN
        IF @llego_documento = 1
            SET @motivo_sin_documento = NULL;
        ELSE IF @motivo_sin_documento IS NOT NULL AND LEN(@motivo_sin_documento) < 3
            THROW 51110, N'El motivo de ingreso sin documento debe tener al menos 3 caracteres.', 1;
    END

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
    @origen_ingreso_id    INT = NULL,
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

    DECLARE @tipo_codigo VARCHAR(30);
    SELECT @tipo_codigo = codigo
    FROM dbo.almacen_tipos_ingreso
    WHERE id = @tipo_ingreso_id AND activo = 1;

    IF @tipo_codigo IS NULL
        THROW 51101, N'El tipo de ingreso seleccionado no existe o está inactivo.', 1;

    IF @tipo_codigo = 'COMPRA_RAPIDA'
    BEGIN
        IF @origen_ingreso_id IS NULL
           OR NOT EXISTS (SELECT 1 FROM dbo.almacen_origenes_ingreso WHERE id = @origen_ingreso_id AND activo = 1 AND requiere_entidad = 0)
        BEGIN
            SELECT TOP 1 @origen_ingreso_id = id
            FROM dbo.almacen_origenes_ingreso
            WHERE activo = 1
            ORDER BY CASE WHEN codigo = 'OTRO' THEN 0 WHEN requiere_entidad = 0 THEN 1 ELSE 2 END, id ASC;
        END
    END

    IF @origen_ingreso_id IS NULL
       OR NOT EXISTS (SELECT 1 FROM dbo.almacen_origenes_ingreso WHERE id = @origen_ingreso_id AND activo = 1)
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

    DECLARE @editor_uid INT = TRY_CONVERT(INT, @usuario_id);
    IF @editor_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE id = @editor_uid)
        SET @editor_uid = NULL;

    DECLARE @receptor_uid INT = TRY_CONVERT(INT, NULLIF(LTRIM(RTRIM(ISNULL(@recibido_por, ''))), ''));
    IF @receptor_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE id = @receptor_uid AND activo = 1)
        THROW 51103, N'El usuario receptor seleccionado no existe o está inactivo.', 1;

    SET @entidad_origen = NULLIF(LTRIM(RTRIM(ISNULL(@entidad_origen, ''))), '');
    SET @entidad_documento = NULLIF(LTRIM(RTRIM(ISNULL(@entidad_documento, ''))), '');
    SET @tipo_documento = NULLIF(UPPER(LTRIM(RTRIM(ISNULL(@tipo_documento, '')))), '');
    SET @numero_documento = NULLIF(LTRIM(RTRIM(ISNULL(@numero_documento, ''))), '');
    SET @motivo_sin_documento = NULLIF(LTRIM(RTRIM(ISNULL(@motivo_sin_documento, ''))), '');
    SET @observaciones = NULLIF(LTRIM(RTRIM(ISNULL(@observaciones, ''))), '');

    IF @tipo_codigo = 'COMPRA_RAPIDA'
    BEGIN
        SET @entidad_origen = NULL;
        SET @entidad_documento = NULL;
        SET @tipo_documento = NULL;
        SET @numero_documento = NULL;
        SET @llego_documento = 0;
        SET @motivo_sin_documento = NULL;
        SET @adjuntos_nuevos_json = NULL;

        IF @observaciones IS NOT NULL AND LEN(@observaciones) < 3
            THROW 51110, N'La observación de la compra rápida debe tener al menos 3 caracteres.', 1;
    END
    ELSE
    BEGIN
        IF @llego_documento = 1
            SET @motivo_sin_documento = NULL;
        ELSE IF @motivo_sin_documento IS NOT NULL AND LEN(@motivo_sin_documento) < 3
            THROW 51110, N'El motivo de ingreso sin documento debe tener al menos 3 caracteres.', 1;
    END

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

-- ==============================================================================
-- Corrección de sp_almacen_listar_catalogos_ingresos (dbo.usuarios.rol -> roles.codigo)
-- ==============================================================================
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
            SELECT CAST(u.id AS NVARCHAR(36)) AS id, u.username, u.nombre_completo AS nombreCompleto, r.codigo AS rol
            FROM dbo.usuarios u
            INNER JOIN dbo.roles r ON r.id = u.rol_id
            WHERE u.activo = 1
            ORDER BY u.nombre_completo ASC
            FOR JSON PATH
        ), '[]') AS usuarios_json;
END
GO
