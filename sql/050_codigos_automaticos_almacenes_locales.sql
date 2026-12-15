-- =============================================================================
-- MIGRACIÓN 050: CÓDIGOS AUTOMÁTICOS CORRELATIVOS Y EDITABLES PARA ALMACENES Y LOCALES
-- Base de datos: DBCIPBeneficios (SQL Server)
-- Fecha: 2026-12-11
-- Descripción:
--   1. Registra secuencias ALMACEN (ALM-000001) y LOCAL (LOC-000001) en dbo.almacen_secuencias.
--   2. Crea dbo.sp_almacen_siguiente_codigo para vista previa sin consumir correlativo.
--   3. Actualiza sp_config_crear_almacen y sp_locales_crear para autogenerar código
--      atómico (UPDLOCK, HOLDLOCK) cuando @codigo sea NULL/vacío y sincronizar la secuencia
--      si el usuario ingresa un código correlativo manual.
--   4. Actualiza sp_config_actualizar_almacen y sp_locales_actualizar para permitir
--      editar el código con validación de formato, unicidad y trazabilidad en historial.
-- =============================================================================

SET NOCOUNT ON;
GO

-- =============================================================================
-- 1. SEED IDEMPOTENTE DE SECUENCIAS EN dbo.almacen_secuencias
-- =============================================================================
MERGE dbo.almacen_secuencias AS tgt
USING (VALUES
    ('ALMACEN', 'ALM', 0, 6),
    ('LOCAL',   'LOC', 0, 6)
) AS src (clave, prefijo, ultimo_numero, longitud_correlativo)
ON tgt.clave = src.clave
WHEN NOT MATCHED BY TARGET THEN
    INSERT (clave, prefijo, ultimo_numero, longitud_correlativo, updated_at)
    VALUES (src.clave, src.prefijo, src.ultimo_numero, src.longitud_correlativo, GETDATE());
GO

-- Sincronizar ultimo_numero con cualquier código correlativo existente (ALM-XXXXXX / LOC-XXXXXX)
DECLARE @max_alm INT = ISNULL((
    SELECT MAX(TRY_CONVERT(INT, SUBSTRING(codigo, 5, 20)))
    FROM dbo.almacen_ubicaciones
    WHERE codigo LIKE 'ALM-%'
      AND LEN(codigo) > 4
      AND SUBSTRING(codigo, 5, 20) NOT LIKE '%[^0-9]%'
), 0);

UPDATE dbo.almacen_secuencias
SET ultimo_numero = @max_alm,
    updated_at = GETDATE()
WHERE clave = 'ALMACEN'
  AND ultimo_numero < @max_alm;

DECLARE @max_loc INT = ISNULL((
    SELECT MAX(TRY_CONVERT(INT, SUBSTRING(codigo, 5, 20)))
    FROM dbo.locales
    WHERE codigo LIKE 'LOC-%'
      AND LEN(codigo) > 4
      AND SUBSTRING(codigo, 5, 20) NOT LIKE '%[^0-9]%'
), 0);

UPDATE dbo.almacen_secuencias
SET ultimo_numero = @max_loc,
    updated_at = GETDATE()
WHERE clave = 'LOCAL'
  AND ultimo_numero < @max_loc;
GO

-- =============================================================================
-- 2. SP DE VISTA PREVIA DEL SIGUIENTE CÓDIGO LIBRE (SIN INCREMENTAR SECUENCIA)
-- =============================================================================
CREATE OR ALTER PROCEDURE dbo.sp_almacen_siguiente_codigo
    @clave VARCHAR(30)
AS
BEGIN
    SET NOCOUNT ON;

    SET @clave = UPPER(LTRIM(RTRIM(ISNULL(@clave, ''))));
    IF @clave NOT IN ('ALMACEN', 'LOCAL')
        THROW 51090, N'La clave de secuencia debe ser ALMACEN o LOCAL.', 1;

    DECLARE @prefijo VARCHAR(10);
    DECLARE @ultimo  INT;
    DECLARE @len     INT;

    SELECT
        @prefijo = prefijo,
        @ultimo  = ultimo_numero,
        @len     = longitud_correlativo
    FROM dbo.almacen_secuencias
    WHERE clave = @clave;

    IF @prefijo IS NULL
    BEGIN
        SET @prefijo = CASE WHEN @clave = 'LOCAL' THEN 'LOC' ELSE 'ALM' END;
        SET @ultimo  = 0;
        SET @len     = 6;
    END

    DECLARE @num INT = @ultimo + 1;
    DECLARE @candidato VARCHAR(20) = @prefijo + '-' + RIGHT(REPLICATE('0', @len) + CAST(@num AS VARCHAR(20)), @len);

    IF @clave = 'ALMACEN'
    BEGIN
        WHILE EXISTS (SELECT 1 FROM dbo.almacen_ubicaciones WHERE codigo = @candidato)
        BEGIN
            SET @num = @num + 1;
            SET @candidato = @prefijo + '-' + RIGHT(REPLICATE('0', @len) + CAST(@num AS VARCHAR(20)), @len);
        END
    END
    ELSE
    BEGIN
        WHILE EXISTS (SELECT 1 FROM dbo.locales WHERE codigo = @candidato)
        BEGIN
            SET @num = @num + 1;
            SET @candidato = @prefijo + '-' + RIGHT(REPLICATE('0', @len) + CAST(@num AS VARCHAR(20)), @len);
        END
    END

    SELECT
        @clave     AS clave,
        @candidato AS codigo_sugerido,
        @num       AS siguiente_numero;
END
GO

-- =============================================================================
-- 3. ACTUALIZAR dbo.sp_config_crear_almacen (@codigo opcional con autogeneración)
-- =============================================================================
CREATE OR ALTER PROCEDURE dbo.sp_config_crear_almacen
    @codigo           VARCHAR(20)   = NULL,
    @nombre           NVARCHAR(150),
    @tipo             VARCHAR(20)   = 'ALMACEN',
    @alcance          VARCHAR(30)   = 'SEDE_CUSCO',
    @responsable      NVARCHAR(150) = NULL,
    @direcciones_json NVARCHAR(MAX),
    @usuario_id       NVARCHAR(36)  = NULL,
    @ip_address       VARCHAR(45)   = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    SET @codigo      = NULLIF(UPPER(LTRIM(RTRIM(ISNULL(@codigo, '')))), '');
    SET @nombre      = LTRIM(RTRIM(ISNULL(@nombre, '')));
    SET @tipo        = UPPER(LTRIM(RTRIM(ISNULL(@tipo, 'ALMACEN'))));
    SET @alcance     = UPPER(LTRIM(RTRIM(ISNULL(@alcance, 'SEDE_CUSCO'))));
    SET @responsable = NULLIF(LTRIM(RTRIM(ISNULL(@responsable, ''))), '');

    IF @codigo IS NOT NULL AND (LEN(@codigo) < 3 OR @codigo LIKE '%[^A-Z0-9_-]%')
        THROW 51088, N'El código es inválido (mínimo 3 caracteres alfanuméricos, guiones o guion bajo).', 1;

    IF LEN(@nombre) < 3
        THROW 51081, N'El nombre del almacén o local es obligatorio y debe tener al menos 3 caracteres.', 1;

    IF @tipo NOT IN ('ALMACEN', 'LOCAL')
        THROW 51082, N'El tipo debe ser ALMACEN o LOCAL.', 1;

    IF @codigo IS NOT NULL AND EXISTS (SELECT 1 FROM dbo.almacen_ubicaciones WHERE codigo = @codigo)
        THROW 51089, N'Ya existe un almacén o local con el mismo código.', 1;

    IF EXISTS (SELECT 1 FROM dbo.almacen_ubicaciones WHERE activo = 1 AND LOWER(LTRIM(RTRIM(nombre))) = LOWER(@nombre))
        THROW 51083, N'Ya existe otro almacén o local activo con el mismo nombre.', 1;

    IF @direcciones_json IS NULL OR ISJSON(@direcciones_json) <> 1
        THROW 51084, N'Debe enviar al menos una dirección principal con formato JSON válido.', 1;

    DECLARE @dirs TABLE (
        etiqueta      NVARCHAR(80)  NOT NULL,
        es_principal  BIT           NOT NULL,
        calle         NVARCHAR(200) NOT NULL,
        numero        VARCHAR(30)   NOT NULL,
        interior      VARCHAR(50)   NULL,
        referencia    NVARCHAR(300) NULL,
        distrito      NVARCHAR(100) NOT NULL,
        provincia     NVARCHAR(100) NOT NULL,
        pais          NVARCHAR(80)  NOT NULL,
        codigo_postal VARCHAR(20)   NULL
    );

    INSERT INTO @dirs
    SELECT
        ISNULL(NULLIF(LTRIM(RTRIM(j.etiqueta)), ''), CASE WHEN ISNULL(j.esPrincipal, 0) = 1 THEN N'Dirección Principal' ELSE N'Dirección Secundaria' END),
        ISNULL(j.esPrincipal, 0),
        LTRIM(RTRIM(ISNULL(j.calle, ''))),
        LTRIM(RTRIM(ISNULL(j.numero, ''))),
        NULLIF(LTRIM(RTRIM(ISNULL(j.interior, ''))), ''),
        NULLIF(LTRIM(RTRIM(ISNULL(j.referencia, ''))), ''),
        LTRIM(RTRIM(ISNULL(j.distrito, ''))),
        LTRIM(RTRIM(ISNULL(j.provincia, ''))),
        LTRIM(RTRIM(ISNULL(j.pais, ''))),
        NULLIF(LTRIM(RTRIM(ISNULL(j.codigoPostal, ''))), '')
    FROM OPENJSON(@direcciones_json)
    WITH (
        etiqueta     NVARCHAR(80)  '$.etiqueta',
        esPrincipal  BIT           '$.esPrincipal',
        calle        NVARCHAR(200) '$.calle',
        numero       VARCHAR(30)   '$.numero',
        interior     VARCHAR(50)   '$.interior',
        referencia   NVARCHAR(300) '$.referencia',
        distrito     NVARCHAR(100) '$.distrito',
        provincia    NVARCHAR(100) '$.provincia',
        pais         NVARCHAR(80)  '$.pais',
        codigoPostal VARCHAR(20)   '$.codigoPostal'
    ) j;

    IF (SELECT COUNT(1) FROM @dirs WHERE es_principal = 1) <> 1
        THROW 51085, N'Debe marcar exactamente una dirección como Principal.', 1;

    IF EXISTS (SELECT 1 FROM @dirs WHERE LEN(calle) < 2 OR LEN(numero) < 1 OR LEN(distrito) < 2 OR LEN(provincia) < 2 OR LEN(pais) < 2)
        THROW 51086, N'Toda dirección debe completar calle/avenida, número, distrito/ciudad, provincia/estado y país.', 1;

    IF EXISTS (SELECT 1 FROM @dirs WHERE codigo_postal IS NOT NULL AND codigo_postal LIKE '%[^A-Za-z0-9 -]%')
        THROW 51087, N'El formato del código postal no es válido (solo letras, números o guiones).', 1;

    DECLARE @dir_resumen NVARCHAR(300);
    SELECT TOP 1 @dir_resumen = dbo.fn_config_formatear_direccion(calle, numero, interior, distrito, provincia, pais, codigo_postal)
    FROM @dirs WHERE es_principal = 1;

    DECLARE @usuario_uid UNIQUEIDENTIFIER = TRY_CONVERT(UNIQUEIDENTIFIER, @usuario_id);
    IF @usuario_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE id = @usuario_uid)
        SET @usuario_uid = NULL;

    DECLARE @seq_clave VARCHAR(30) = CASE WHEN @tipo = 'LOCAL' THEN 'LOCAL' ELSE 'ALMACEN' END;
    DECLARE @prefijo VARCHAR(10);
    DECLARE @seq_num INT;
    DECLARE @seq_len INT;
    DECLARE @nuevo_id INT;

    BEGIN TRANSACTION;
    BEGIN TRY
        SELECT
            @prefijo = prefijo,
            @seq_num = ultimo_numero,
            @seq_len = longitud_correlativo
        FROM dbo.almacen_secuencias WITH (UPDLOCK, HOLDLOCK)
        WHERE clave = @seq_clave;

        IF @prefijo IS NULL
        BEGIN
            SET @prefijo = CASE WHEN @seq_clave = 'LOCAL' THEN 'LOC' ELSE 'ALM' END;
            SET @seq_num = 0;
            SET @seq_len = 6;
            INSERT INTO dbo.almacen_secuencias (clave, prefijo, ultimo_numero, longitud_correlativo, updated_at)
            VALUES (@seq_clave, @prefijo, 0, @seq_len, GETDATE());
        END

        IF @codigo IS NULL
        BEGIN
            SET @seq_num = @seq_num + 1;
            SET @codigo = @prefijo + '-' + RIGHT(REPLICATE('0', @seq_len) + CAST(@seq_num AS VARCHAR(20)), @seq_len);

            WHILE EXISTS (SELECT 1 FROM dbo.almacen_ubicaciones WHERE codigo = @codigo)
            BEGIN
                SET @seq_num = @seq_num + 1;
                SET @codigo = @prefijo + '-' + RIGHT(REPLICATE('0', @seq_len) + CAST(@seq_num AS VARCHAR(20)), @seq_len);
            END

            UPDATE dbo.almacen_secuencias
            SET ultimo_numero = @seq_num,
                updated_at = GETDATE()
            WHERE clave = @seq_clave;
        END
        ELSE
        BEGIN
            IF EXISTS (SELECT 1 FROM dbo.almacen_ubicaciones WITH (UPDLOCK, HOLDLOCK) WHERE codigo = @codigo)
                THROW 51089, N'Ya existe un almacén o local con el mismo código.', 1;

            -- Si el código manual sigue el patrón PREFIJO-NNNNNN, adelantar la secuencia
            IF @codigo LIKE @prefijo + '-%'
               AND LEN(@codigo) > LEN(@prefijo) + 1
               AND SUBSTRING(@codigo, LEN(@prefijo) + 2, 20) NOT LIKE '%[^0-9]%'
            BEGIN
                DECLARE @manual_num INT = TRY_CONVERT(INT, SUBSTRING(@codigo, LEN(@prefijo) + 2, 20));
                IF @manual_num IS NOT NULL AND @manual_num > @seq_num
                BEGIN
                    UPDATE dbo.almacen_secuencias
                    SET ultimo_numero = @manual_num,
                        updated_at = GETDATE()
                    WHERE clave = @seq_clave;
                END
            END
        END

        INSERT INTO dbo.almacen_ubicaciones (codigo, nombre, tipo, alcance, direccion, responsable, activo, actualizado_por)
        VALUES (@codigo, @nombre, @tipo, @alcance, @dir_resumen, @responsable, 1, @usuario_uid);

        SET @nuevo_id = SCOPE_IDENTITY();

        INSERT INTO dbo.almacen_ubicacion_direcciones (
            ubicacion_id, etiqueta, es_principal, calle, numero, interior,
            referencia, distrito, provincia, pais, codigo_postal, activo
        )
        SELECT
            @nuevo_id, etiqueta, es_principal, calle, numero, interior,
            referencia, distrito, provincia, pais, codigo_postal, 1
        FROM @dirs;

        DECLARE @new_json NVARCHAR(MAX) = (
            SELECT
                u.codigo, u.nombre, u.tipo, u.alcance, u.responsable, u.activo, u.direccion AS direccionPrincipal,
                (
                    SELECT id, etiqueta, es_principal AS esPrincipal, calle, numero, interior, referencia, distrito, provincia, pais, codigo_postal AS codigoPostal
                    FROM dbo.almacen_ubicacion_direcciones
                    WHERE ubicacion_id = u.id AND activo = 1
                    ORDER BY es_principal DESC, id ASC
                    FOR JSON PATH
                ) AS direcciones
            FROM dbo.almacen_ubicaciones u
            WHERE u.id = @nuevo_id
            FOR JSON PATH, WITHOUT_ARRAY_WRAPPER
        );

        INSERT INTO dbo.almacen_ubicacion_historial (
            ubicacion_id, accion, usuario_id, valores_anteriores_json,
            valores_nuevos_json, resumen_cambio, ip_address
        )
        VALUES (
            @nuevo_id, 'CREATE', @usuario_uid, NULL,
            @new_json, N'Registro inicial de ' + @tipo + N' (' + @codigo + N'): "' + @nombre + N'".', @ip_address
        );

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH

    EXEC dbo.sp_config_obtener_almacen_detalle @ubicacion_id = @nuevo_id;
END
GO

-- =============================================================================
-- 4. ACTUALIZAR dbo.sp_config_actualizar_almacen (permite editar @codigo con trazabilidad)
-- =============================================================================
CREATE OR ALTER PROCEDURE dbo.sp_config_actualizar_almacen
    @ubicacion_id     INT,
    @nombre           NVARCHAR(150),
    @tipo             VARCHAR(20),
    @alcance          VARCHAR(30)   = 'SEDE_CUSCO',
    @responsable      NVARCHAR(150) = NULL,
    @activo           BIT           = 1,
    @direcciones_json NVARCHAR(MAX),
    @usuario_id       NVARCHAR(36)  = NULL,
    @ip_address       VARCHAR(45)   = NULL,
    @codigo           VARCHAR(20)   = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_ubicaciones WHERE id = @ubicacion_id)
        THROW 51080, N'El almacén o local solicitado no existe.', 1;

    SET @codigo      = NULLIF(UPPER(LTRIM(RTRIM(ISNULL(@codigo, '')))), '');
    SET @nombre      = LTRIM(RTRIM(ISNULL(@nombre, '')));
    SET @tipo        = UPPER(LTRIM(RTRIM(ISNULL(@tipo, 'ALMACEN'))));
    SET @alcance     = UPPER(LTRIM(RTRIM(ISNULL(@alcance, 'SEDE_CUSCO'))));
    SET @responsable = NULLIF(LTRIM(RTRIM(ISNULL(@responsable, ''))), '');

    DECLARE @old_codigo VARCHAR(20), @old_nombre NVARCHAR(150), @old_dir NVARCHAR(300), @old_activo BIT;
    SELECT @old_codigo = codigo, @old_nombre = nombre, @old_dir = direccion, @old_activo = activo
    FROM dbo.almacen_ubicaciones WHERE id = @ubicacion_id;

    IF @codigo IS NULL
        SET @codigo = @old_codigo;

    IF LEN(@codigo) < 3 OR @codigo LIKE '%[^A-Z0-9_-]%'
        THROW 51088, N'El código es inválido (mínimo 3 caracteres alfanuméricos, guiones o guion bajo).', 1;

    IF @codigo <> @old_codigo AND EXISTS (
        SELECT 1 FROM dbo.almacen_ubicaciones WHERE id <> @ubicacion_id AND codigo = @codigo
    )
        THROW 51089, N'Ya existe otro almacén o local con el mismo código.', 1;

    IF LEN(@nombre) < 3
        THROW 51081, N'El nombre del almacén o local es obligatorio y debe tener al menos 3 caracteres.', 1;

    IF @tipo NOT IN ('ALMACEN', 'LOCAL')
        THROW 51082, N'El tipo debe ser ALMACEN o LOCAL.', 1;

    IF EXISTS (
        SELECT 1 FROM dbo.almacen_ubicaciones
        WHERE id <> @ubicacion_id
          AND activo = 1
          AND LOWER(LTRIM(RTRIM(nombre))) = LOWER(@nombre)
    )
        THROW 51083, N'Ya existe otro almacén o local activo con el mismo nombre. Ingrese un nombre único.', 1;

    IF @direcciones_json IS NULL OR ISJSON(@direcciones_json) <> 1
        THROW 51084, N'Debe enviar al menos una dirección principal con formato JSON válido.', 1;

    DECLARE @dirs TABLE (
        id            INT           NULL,
        etiqueta      NVARCHAR(80)  NOT NULL,
        es_principal  BIT           NOT NULL,
        calle         NVARCHAR(200) NOT NULL,
        numero        VARCHAR(30)   NOT NULL,
        interior      VARCHAR(50)   NULL,
        referencia    NVARCHAR(300) NULL,
        distrito      NVARCHAR(100) NOT NULL,
        provincia     NVARCHAR(100) NOT NULL,
        pais          NVARCHAR(80)  NOT NULL,
        codigo_postal VARCHAR(20)   NULL
    );

    INSERT INTO @dirs (id, etiqueta, es_principal, calle, numero, interior, referencia, distrito, provincia, pais, codigo_postal)
    SELECT
        j.id,
        ISNULL(NULLIF(LTRIM(RTRIM(j.etiqueta)), ''), CASE WHEN ISNULL(j.esPrincipal, 0) = 1 THEN N'Dirección Principal' ELSE N'Dirección Secundaria' END),
        ISNULL(j.esPrincipal, 0),
        LTRIM(RTRIM(ISNULL(j.calle, ''))),
        LTRIM(RTRIM(ISNULL(j.numero, ''))),
        NULLIF(LTRIM(RTRIM(ISNULL(j.interior, ''))), ''),
        NULLIF(LTRIM(RTRIM(ISNULL(j.referencia, ''))), ''),
        LTRIM(RTRIM(ISNULL(j.distrito, ''))),
        LTRIM(RTRIM(ISNULL(j.provincia, ''))),
        LTRIM(RTRIM(ISNULL(j.pais, ''))),
        NULLIF(LTRIM(RTRIM(ISNULL(j.codigoPostal, ''))), '')
    FROM OPENJSON(@direcciones_json)
    WITH (
        id           INT           '$.id',
        etiqueta     NVARCHAR(80)  '$.etiqueta',
        esPrincipal  BIT           '$.esPrincipal',
        calle        NVARCHAR(200) '$.calle',
        numero       VARCHAR(30)   '$.numero',
        interior     VARCHAR(50)   '$.interior',
        referencia   NVARCHAR(300) '$.referencia',
        distrito     NVARCHAR(100) '$.distrito',
        provincia    NVARCHAR(100) '$.provincia',
        pais         NVARCHAR(80)  '$.pais',
        codigoPostal VARCHAR(20)   '$.codigoPostal'
    ) j;

    IF (SELECT COUNT(1) FROM @dirs) = 0
        THROW 51084, N'Debe registrar al menos una dirección principal para el almacén o local.', 1;

    IF (SELECT COUNT(1) FROM @dirs WHERE es_principal = 1) <> 1
        THROW 51085, N'Debe marcar exactamente una dirección como Principal.', 1;

    IF EXISTS (
        SELECT 1 FROM @dirs
        WHERE LEN(calle) < 2 OR LEN(numero) < 1 OR LEN(distrito) < 2 OR LEN(provincia) < 2 OR LEN(pais) < 2
    )
        THROW 51086, N'Toda dirección debe completar los campos obligatorios: calle/avenida, número, distrito/ciudad, provincia/estado y país.', 1;

    IF EXISTS (SELECT 1 FROM @dirs WHERE codigo_postal IS NOT NULL AND codigo_postal LIKE '%[^A-Za-z0-9 -]%')
        THROW 51087, N'El formato del código postal no es válido (solo letras, números o guiones).', 1;

    DECLARE @nueva_dir_resumen NVARCHAR(300);
    SELECT TOP 1
        @nueva_dir_resumen = dbo.fn_config_formatear_direccion(calle, numero, interior, distrito, provincia, pais, codigo_postal)
    FROM @dirs
    WHERE es_principal = 1;

    DECLARE @old_json NVARCHAR(MAX) = (
        SELECT
            u.codigo, u.nombre, u.tipo, u.alcance, u.responsable, u.activo, u.direccion AS direccionPrincipal,
            (
                SELECT id, etiqueta, es_principal AS esPrincipal, calle, numero, interior, referencia, distrito, provincia, pais, codigo_postal AS codigoPostal
                FROM dbo.almacen_ubicacion_direcciones
                WHERE ubicacion_id = u.id AND activo = 1
                ORDER BY es_principal DESC, id ASC
                FOR JSON PATH
            ) AS direcciones
        FROM dbo.almacen_ubicaciones u
        WHERE u.id = @ubicacion_id
        FOR JSON PATH, WITHOUT_ARRAY_WRAPPER
    );

    DECLARE @usuario_uid UNIQUEIDENTIFIER = TRY_CONVERT(UNIQUEIDENTIFIER, @usuario_id);
    IF @usuario_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE id = @usuario_uid)
        SET @usuario_uid = NULL;

    BEGIN TRANSACTION;
    BEGIN TRY
        IF @codigo <> @old_codigo
        BEGIN
            IF EXISTS (SELECT 1 FROM dbo.almacen_ubicaciones WITH (UPDLOCK, HOLDLOCK) WHERE id <> @ubicacion_id AND codigo = @codigo)
                THROW 51089, N'Ya existe otro almacén o local con el mismo código.', 1;

            DECLARE @seq_clave VARCHAR(30) = CASE WHEN @tipo = 'LOCAL' THEN 'LOCAL' ELSE 'ALMACEN' END;
            DECLARE @prefijo VARCHAR(10);
            DECLARE @seq_num INT;

            SELECT @prefijo = prefijo, @seq_num = ultimo_numero
            FROM dbo.almacen_secuencias WITH (UPDLOCK, HOLDLOCK)
            WHERE clave = @seq_clave;

            IF @prefijo IS NOT NULL
               AND @codigo LIKE @prefijo + '-%'
               AND LEN(@codigo) > LEN(@prefijo) + 1
               AND SUBSTRING(@codigo, LEN(@prefijo) + 2, 20) NOT LIKE '%[^0-9]%'
            BEGIN
                DECLARE @edit_num INT = TRY_CONVERT(INT, SUBSTRING(@codigo, LEN(@prefijo) + 2, 20));
                IF @edit_num IS NOT NULL AND @edit_num > @seq_num
                BEGIN
                    UPDATE dbo.almacen_secuencias
                    SET ultimo_numero = @edit_num,
                        updated_at = GETDATE()
                    WHERE clave = @seq_clave;
                END
            END
        END

        UPDATE dbo.almacen_ubicaciones
        SET codigo = @codigo,
            nombre = @nombre,
            tipo = @tipo,
            alcance = @alcance,
            responsable = @responsable,
            direccion = @nueva_dir_resumen,
            activo = ISNULL(@activo, 1),
            actualizado_por = @usuario_uid,
            updated_at = GETDATE()
        WHERE id = @ubicacion_id;

        UPDATE dbo.almacen_ubicacion_direcciones
        SET activo = 0, es_principal = 0, updated_at = GETDATE()
        WHERE ubicacion_id = @ubicacion_id;

        UPDATE d
        SET d.etiqueta = src.etiqueta,
            d.es_principal = src.es_principal,
            d.calle = src.calle,
            d.numero = src.numero,
            d.interior = src.interior,
            d.referencia = src.referencia,
            d.distrito = src.distrito,
            d.provincia = src.provincia,
            d.pais = src.pais,
            d.codigo_postal = src.codigo_postal,
            d.activo = 1,
            d.updated_at = GETDATE()
        FROM dbo.almacen_ubicacion_direcciones d
        INNER JOIN @dirs src ON src.id = d.id
        WHERE d.ubicacion_id = @ubicacion_id;

        INSERT INTO dbo.almacen_ubicacion_direcciones (
            ubicacion_id, etiqueta, es_principal, calle, numero, interior,
            referencia, distrito, provincia, pais, codigo_postal, activo
        )
        SELECT
            @ubicacion_id, src.etiqueta, src.es_principal, src.calle, src.numero, src.interior,
            src.referencia, src.distrito, src.provincia, src.pais, src.codigo_postal, 1
        FROM @dirs src
        WHERE src.id IS NULL
           OR NOT EXISTS (
               SELECT 1 FROM dbo.almacen_ubicacion_direcciones d
               WHERE d.id = src.id AND d.ubicacion_id = @ubicacion_id
           );

        DECLARE @new_json NVARCHAR(MAX) = (
            SELECT
                u.codigo, u.nombre, u.tipo, u.alcance, u.responsable, u.activo, u.direccion AS direccionPrincipal,
                (
                    SELECT id, etiqueta, es_principal AS esPrincipal, calle, numero, interior, referencia, distrito, provincia, pais, codigo_postal AS codigoPostal
                    FROM dbo.almacen_ubicacion_direcciones
                    WHERE ubicacion_id = u.id AND activo = 1
                    ORDER BY es_principal DESC, id ASC
                    FOR JSON PATH
                ) AS direcciones
            FROM dbo.almacen_ubicaciones u
            WHERE u.id = @ubicacion_id
            FOR JSON PATH, WITHOUT_ARRAY_WRAPPER
        );

        DECLARE @resumen NVARCHAR(500) = N'';
        IF @old_codigo <> @codigo
            SET @resumen = @resumen + N'Código: "' + @old_codigo + N'" → "' + @codigo + N'". ';
        IF @old_nombre <> @nombre
            SET @resumen = @resumen + N'Nombre: "' + @old_nombre + N'" → "' + @nombre + N'". ';
        IF ISNULL(@old_dir, N'') <> ISNULL(@nueva_dir_resumen, N'')
            SET @resumen = @resumen + N'Dirección principal actualizada. ';
        IF @old_activo <> ISNULL(@activo, 1)
            SET @resumen = @resumen + N'Estado cambiado a ' + CASE WHEN ISNULL(@activo, 1) = 1 THEN N'ACTIVO' ELSE N'INACTIVO' END + N'. ';
        IF LEN(@resumen) = 0
            SET @resumen = N'Actualización de direcciones y datos de configuración.';

        INSERT INTO dbo.almacen_ubicacion_historial (
            ubicacion_id, accion, usuario_id, valores_anteriores_json,
            valores_nuevos_json, resumen_cambio, ip_address
        )
        VALUES (
            @ubicacion_id, 'UPDATE', @usuario_uid, @old_json,
            @new_json, LTRIM(RTRIM(@resumen)), @ip_address
        );

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH

    EXEC dbo.sp_config_obtener_almacen_detalle @ubicacion_id = @ubicacion_id;
END
GO

-- =============================================================================
-- 5. ACTUALIZAR dbo.sp_locales_crear (@codigo opcional con autogeneración LOC-XXXXXX)
-- =============================================================================
CREATE OR ALTER PROCEDURE dbo.sp_locales_crear
    @codigo           VARCHAR(20)   = NULL,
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

    SET @codigo      = NULLIF(UPPER(LTRIM(RTRIM(ISNULL(@codigo, '')))), '');
    SET @nombre      = LTRIM(RTRIM(ISNULL(@nombre, '')));
    SET @alcance     = UPPER(LTRIM(RTRIM(ISNULL(@alcance, 'SEDE_CUSCO'))));
    SET @responsable = NULLIF(LTRIM(RTRIM(ISNULL(@responsable, ''))), '');
    SET @telefono    = NULLIF(LTRIM(RTRIM(ISNULL(@telefono, ''))), '');

    IF @codigo IS NOT NULL AND (LEN(@codigo) < 3 OR @codigo LIKE '%[^A-Z0-9_-]%')
        THROW 51151, N'El código del local es inválido (mínimo 3 caracteres alfanuméricos, guiones o guion bajo).', 1;

    IF LEN(@nombre) < 3
        THROW 51152, N'El nombre del local es obligatorio y debe tener al menos 3 caracteres.', 1;

    IF @codigo IS NOT NULL AND EXISTS (SELECT 1 FROM dbo.locales WHERE codigo = @codigo)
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

    DECLARE @prefijo VARCHAR(10);
    DECLARE @seq_num INT;
    DECLARE @seq_len INT;
    DECLARE @nuevo_id INT;

    BEGIN TRANSACTION;
    BEGIN TRY
        SELECT
            @prefijo = prefijo,
            @seq_num = ultimo_numero,
            @seq_len = longitud_correlativo
        FROM dbo.almacen_secuencias WITH (UPDLOCK, HOLDLOCK)
        WHERE clave = 'LOCAL';

        IF @prefijo IS NULL
        BEGIN
            SET @prefijo = 'LOC';
            SET @seq_num = 0;
            SET @seq_len = 6;
            INSERT INTO dbo.almacen_secuencias (clave, prefijo, ultimo_numero, longitud_correlativo, updated_at)
            VALUES ('LOCAL', @prefijo, 0, @seq_len, GETDATE());
        END

        IF @codigo IS NULL
        BEGIN
            SET @seq_num = @seq_num + 1;
            SET @codigo = @prefijo + '-' + RIGHT(REPLICATE('0', @seq_len) + CAST(@seq_num AS VARCHAR(20)), @seq_len);

            WHILE EXISTS (SELECT 1 FROM dbo.locales WHERE codigo = @codigo)
            BEGIN
                SET @seq_num = @seq_num + 1;
                SET @codigo = @prefijo + '-' + RIGHT(REPLICATE('0', @seq_len) + CAST(@seq_num AS VARCHAR(20)), @seq_len);
            END

            UPDATE dbo.almacen_secuencias
            SET ultimo_numero = @seq_num,
                updated_at = GETDATE()
            WHERE clave = 'LOCAL';
        END
        ELSE
        BEGIN
            IF EXISTS (SELECT 1 FROM dbo.locales WITH (UPDLOCK, HOLDLOCK) WHERE codigo = @codigo)
                THROW 51153, N'Ya existe un local registrado con el mismo código.', 1;

            IF @codigo LIKE @prefijo + '-%'
               AND LEN(@codigo) > LEN(@prefijo) + 1
               AND SUBSTRING(@codigo, LEN(@prefijo) + 2, 20) NOT LIKE '%[^0-9]%'
            BEGIN
                DECLARE @manual_num INT = TRY_CONVERT(INT, SUBSTRING(@codigo, LEN(@prefijo) + 2, 20));
                IF @manual_num IS NOT NULL AND @manual_num > @seq_num
                BEGIN
                    UPDATE dbo.almacen_secuencias
                    SET ultimo_numero = @manual_num,
                        updated_at = GETDATE()
                    WHERE clave = 'LOCAL';
                END
            END
        END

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
        VALUES (@nuevo_id, 'CREATE', @usuario_uid, NULL, @new_json, N'Registro inicial de local (' + @codigo + N'): "' + @nombre + N'".', @ip_address);

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH

    EXEC dbo.sp_locales_obtener_detalle @local_id = @nuevo_id;
END
GO

-- =============================================================================
-- 6. ACTUALIZAR dbo.sp_locales_actualizar (permite editar @codigo con trazabilidad)
-- =============================================================================
CREATE OR ALTER PROCEDURE dbo.sp_locales_actualizar
    @local_id         INT,
    @nombre           NVARCHAR(150),
    @alcance          VARCHAR(30)   = 'SEDE_CUSCO',
    @responsable      NVARCHAR(150) = NULL,
    @telefono         VARCHAR(40)   = NULL,
    @activo           BIT           = 1,
    @direcciones_json NVARCHAR(MAX),
    @usuario_id       NVARCHAR(36)  = NULL,
    @ip_address       VARCHAR(45)   = NULL,
    @codigo           VARCHAR(20)   = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    IF NOT EXISTS (SELECT 1 FROM dbo.locales WHERE id = @local_id)
        THROW 51150, N'El local solicitado no existe.', 1;

    SET @codigo      = NULLIF(UPPER(LTRIM(RTRIM(ISNULL(@codigo, '')))), '');
    SET @nombre      = LTRIM(RTRIM(ISNULL(@nombre, '')));
    SET @alcance     = UPPER(LTRIM(RTRIM(ISNULL(@alcance, 'SEDE_CUSCO'))));
    SET @responsable = NULLIF(LTRIM(RTRIM(ISNULL(@responsable, ''))), '');
    SET @telefono    = NULLIF(LTRIM(RTRIM(ISNULL(@telefono, ''))), '');

    DECLARE @old_codigo VARCHAR(20), @old_nombre NVARCHAR(150), @old_activo BIT;
    SELECT @old_codigo = codigo, @old_nombre = nombre, @old_activo = activo
    FROM dbo.locales WHERE id = @local_id;

    IF @codigo IS NULL
        SET @codigo = @old_codigo;

    IF LEN(@codigo) < 3 OR @codigo LIKE '%[^A-Z0-9_-]%'
        THROW 51151, N'El código del local es inválido (mínimo 3 caracteres alfanuméricos, guiones o guion bajo).', 1;

    IF @codigo <> @old_codigo AND EXISTS (
        SELECT 1 FROM dbo.locales WHERE id <> @local_id AND codigo = @codigo
    )
        THROW 51153, N'Ya existe otro local registrado con el mismo código.', 1;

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

    DECLARE @old_json NVARCHAR(MAX) = (
        SELECT l.codigo, l.nombre, l.alcance, l.responsable, l.telefono, l.activo, l.direccion AS direccionPrincipal
        FROM dbo.locales l WHERE l.id = @local_id
        FOR JSON PATH, WITHOUT_ARRAY_WRAPPER
    );

    DECLARE @usuario_uid UNIQUEIDENTIFIER = TRY_CONVERT(UNIQUEIDENTIFIER, @usuario_id);
    IF @usuario_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE id = @usuario_uid)
        SET @usuario_uid = NULL;

    BEGIN TRANSACTION;
    BEGIN TRY
        IF @codigo <> @old_codigo
        BEGIN
            IF EXISTS (SELECT 1 FROM dbo.locales WITH (UPDLOCK, HOLDLOCK) WHERE id <> @local_id AND codigo = @codigo)
                THROW 51153, N'Ya existe otro local registrado con el mismo código.', 1;

            DECLARE @prefijo VARCHAR(10);
            DECLARE @seq_num INT;

            SELECT @prefijo = prefijo, @seq_num = ultimo_numero
            FROM dbo.almacen_secuencias WITH (UPDLOCK, HOLDLOCK)
            WHERE clave = 'LOCAL';

            IF @prefijo IS NOT NULL
               AND @codigo LIKE @prefijo + '-%'
               AND LEN(@codigo) > LEN(@prefijo) + 1
               AND SUBSTRING(@codigo, LEN(@prefijo) + 2, 20) NOT LIKE '%[^0-9]%'
            BEGIN
                DECLARE @edit_num INT = TRY_CONVERT(INT, SUBSTRING(@codigo, LEN(@prefijo) + 2, 20));
                IF @edit_num IS NOT NULL AND @edit_num > @seq_num
                BEGIN
                    UPDATE dbo.almacen_secuencias
                    SET ultimo_numero = @edit_num,
                        updated_at = GETDATE()
                    WHERE clave = 'LOCAL';
                END
            END
        END

        UPDATE dbo.locales
        SET codigo = @codigo,
            nombre = @nombre,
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
            SELECT l.codigo, l.nombre, l.alcance, l.responsable, l.telefono, l.activo, l.direccion AS direccionPrincipal
            FROM dbo.locales l WHERE l.id = @local_id
            FOR JSON PATH, WITHOUT_ARRAY_WRAPPER
        );

        DECLARE @resumen NVARCHAR(500) = N'';
        IF @old_codigo <> @codigo SET @resumen = @resumen + N'Código: "' + @old_codigo + N'" → "' + @codigo + N'". ';
        IF @old_nombre <> @nombre SET @resumen = @resumen + N'Nombre: "' + @old_nombre + N'" → "' + @nombre + N'". ';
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

PRINT 'Migración 050_codigos_automaticos_almacenes_locales aplicada correctamente en DBCIPBeneficios.';
GO
