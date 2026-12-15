-- ==============================================================================
-- MIGRACIÓN 042: Configuraciones — Administración de Almacenes, Locales y Direcciones
-- Base de datos: DBCIPBeneficios (SQL Server)
-- Estándares:
--   - PK numérica INT IDENTITY(1,1), FKs físicas reales, 3FN
--   - Soporta múltiples direcciones estructuradas por almacén/local (1 principal obligatoria)
--   - Historial inmutable de cambios (valores anteriores vs nuevos, usuario, fecha, IP)
--   - Sin eliminación física (solo estado activo/inactivo)
--   - CERO impacto sobre almacen_stock, almacen_movimientos o almacen_mermas
-- Idempotente: puede re-ejecutarse múltiples veces sin error.
-- ==============================================================================

USE DBCIPBeneficios;
GO

SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

-- ==============================================================================
-- 1. EXTENSIÓN DE ALMACEN_UBICACIONES (TIPO, ALCANCE Y AUDITORÍA TÉCNICA)
-- ==============================================================================

IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'almacen_ubicaciones' AND COLUMN_NAME = 'tipo')
BEGIN
    ALTER TABLE dbo.almacen_ubicaciones ADD
        tipo            VARCHAR(20)      NOT NULL CONSTRAINT DF_almacen_ub_tipo DEFAULT ('ALMACEN'),
        alcance         VARCHAR(30)      NOT NULL CONSTRAINT DF_almacen_ub_alcance DEFAULT ('SEDE_CUSCO'),
        actualizado_por UNIQUEIDENTIFIER NULL;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_almacen_ubicaciones_tipo')
BEGIN
    ALTER TABLE dbo.almacen_ubicaciones ADD
        CONSTRAINT CK_almacen_ubicaciones_tipo CHECK (tipo IN ('ALMACEN', 'LOCAL'));
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'FK_almacen_ubicaciones_usuario_editor')
BEGIN
    ALTER TABLE dbo.almacen_ubicaciones ADD
        CONSTRAINT FK_almacen_ubicaciones_usuario_editor
            FOREIGN KEY (actualizado_por) REFERENCES dbo.usuarios(id);
END
GO

-- Sembrar locales institucionales de ejemplo si no existen
IF NOT EXISTS (SELECT 1 FROM dbo.almacen_ubicaciones WHERE codigo = 'LOC-SEDE-CUSCO')
BEGIN
    INSERT INTO dbo.almacen_ubicaciones (codigo, nombre, tipo, alcance, direccion, responsable, activo)
    VALUES ('LOC-SEDE-CUSCO', N'Local Sede Principal CIP Cusco', 'LOCAL', 'SEDE_CUSCO', N'Urb. Larapa Grande A-1, San Jerónimo, Cusco', N'Administración General', 1);
END

IF NOT EXISTS (SELECT 1 FROM dbo.almacen_ubicaciones WHERE codigo = 'LOC-CENTRO')
BEGIN
    INSERT INTO dbo.almacen_ubicaciones (codigo, nombre, tipo, alcance, direccion, responsable, activo)
    VALUES ('LOC-CENTRO', N'Local Institucional Centro Histórico', 'LOCAL', 'SEDE_CUSCO', N'Av. El Sol 520, Cusco, Cusco', N'Mesa de Partes', 1);
END
GO

-- ==============================================================================
-- 2. TABLA NORMALIZADA 3FN: DIRECCIONES ESTRUCTURADAS DE ALMACENES Y LOCALES
-- ==============================================================================

IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.almacen_ubicacion_direcciones') AND type = 'U')
BEGIN
    CREATE TABLE dbo.almacen_ubicacion_direcciones (
        id            INT IDENTITY(1,1) NOT NULL,
        ubicacion_id  INT               NOT NULL,
        etiqueta      NVARCHAR(80)      NOT NULL CONSTRAINT DF_almacen_dir_etiqueta DEFAULT (N'Principal'),
        es_principal  BIT               NOT NULL CONSTRAINT DF_almacen_dir_principal DEFAULT (0),
        calle         NVARCHAR(200)     NOT NULL,
        numero        VARCHAR(30)       NOT NULL,
        interior      VARCHAR(50)       NULL,
        referencia    NVARCHAR(300)     NULL,
        distrito      NVARCHAR(100)     NOT NULL,
        provincia     NVARCHAR(100)     NOT NULL,
        pais          NVARCHAR(80)      NOT NULL CONSTRAINT DF_almacen_dir_pais DEFAULT (N'Perú'),
        codigo_postal VARCHAR(20)       NULL,
        activo        BIT               NOT NULL CONSTRAINT DF_almacen_dir_activo DEFAULT (1),
        created_at    DATETIME2         NOT NULL CONSTRAINT DF_almacen_dir_created DEFAULT (GETDATE()),
        updated_at    DATETIME2         NOT NULL CONSTRAINT DF_almacen_dir_updated DEFAULT (GETDATE()),

        CONSTRAINT PK_almacen_ubicacion_direcciones PRIMARY KEY CLUSTERED (id),
        CONSTRAINT CK_almacen_dir_obligatorios CHECK (
            LEN(LTRIM(RTRIM(calle))) >= 2 AND
            LEN(LTRIM(RTRIM(numero))) >= 1 AND
            LEN(LTRIM(RTRIM(distrito))) >= 2 AND
            LEN(LTRIM(RTRIM(provincia))) >= 2 AND
            LEN(LTRIM(RTRIM(pais))) >= 2
        ),
        CONSTRAINT FK_almacen_ubicacion_direcciones_ubicacion
            FOREIGN KEY (ubicacion_id) REFERENCES dbo.almacen_ubicaciones(id) ON DELETE CASCADE
    );

    CREATE INDEX IX_almacen_dir_ubicacion ON dbo.almacen_ubicacion_direcciones (ubicacion_id, activo, es_principal DESC);

    -- Garantía física en BD: máximo 1 dirección principal activa por almacén/local
    CREATE UNIQUE INDEX UX_almacen_dir_principal
        ON dbo.almacen_ubicacion_direcciones (ubicacion_id)
        WHERE es_principal = 1 AND activo = 1;
END
GO

-- Migrar direcciones iniciales para ubicaciones que aún no tienen dirección estructurada
INSERT INTO dbo.almacen_ubicacion_direcciones (
    ubicacion_id, etiqueta, es_principal, calle, numero, interior,
    referencia, distrito, provincia, pais, codigo_postal, activo
)
SELECT
    u.id,
    N'Dirección Principal',
    1,
    ISNULL(NULLIF(LTRIM(RTRIM(u.direccion)), ''), N'Urb. Larapa Grande'),
    'S/N',
    NULL,
    N'Sede institucional CIP Cusco',
    N'San Jerónimo',
    N'Cusco',
    N'Perú',
    '08006',
    1
FROM dbo.almacen_ubicaciones u
WHERE NOT EXISTS (
    SELECT 1 FROM dbo.almacen_ubicacion_direcciones d
    WHERE d.ubicacion_id = u.id AND d.activo = 1
);
GO

-- ==============================================================================
-- 3. TABLA INMUTABLE DE HISTORIAL DE CAMBIOS DE ALMACENES Y LOCALES
-- ==============================================================================

IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.almacen_ubicacion_historial') AND type = 'U')
BEGIN
    CREATE TABLE dbo.almacen_ubicacion_historial (
        id                      INT IDENTITY(1,1) NOT NULL,
        ubicacion_id            INT               NOT NULL,
        accion                  VARCHAR(30)       NOT NULL, -- CREATE | UPDATE | CAMBIO_ESTADO
        usuario_id              UNIQUEIDENTIFIER  NULL,
        valores_anteriores_json NVARCHAR(MAX)     NULL,
        valores_nuevos_json     NVARCHAR(MAX)     NOT NULL,
        resumen_cambio          NVARCHAR(500)     NULL,
        ip_address              VARCHAR(45)       NULL,
        created_at              DATETIME2         NOT NULL CONSTRAINT DF_almacen_uh_created DEFAULT (GETDATE()),

        CONSTRAINT PK_almacen_ubicacion_historial PRIMARY KEY CLUSTERED (id),
        CONSTRAINT CK_almacen_uh_accion CHECK (accion IN ('CREATE', 'UPDATE', 'CAMBIO_ESTADO')),
        CONSTRAINT FK_almacen_ubicacion_historial_ubicacion
            FOREIGN KEY (ubicacion_id) REFERENCES dbo.almacen_ubicaciones(id),
        CONSTRAINT FK_almacen_ubicacion_historial_usuario
            FOREIGN KEY (usuario_id) REFERENCES dbo.usuarios(id)
    );

    CREATE INDEX IX_almacen_uh_ubicacion_fecha ON dbo.almacen_ubicacion_historial (ubicacion_id, created_at DESC);
END
GO

-- ==============================================================================
-- 4. FUNCIÓN AUXILIAR DE FORMATEO DE DIRECCIÓN PRINCIPAL
-- ==============================================================================

CREATE OR ALTER FUNCTION dbo.fn_config_formatear_direccion (
    @calle         NVARCHAR(200),
    @numero        VARCHAR(30),
    @interior      VARCHAR(50),
    @distrito      NVARCHAR(100),
    @provincia     NVARCHAR(100),
    @pais          NVARCHAR(80),
    @codigo_postal VARCHAR(20)
)
RETURNS NVARCHAR(450)
AS
BEGIN
    DECLARE @res NVARCHAR(450) = LTRIM(RTRIM(@calle)) + N' ' + LTRIM(RTRIM(@numero));
    IF NULLIF(LTRIM(RTRIM(ISNULL(@interior, ''))), '') IS NOT NULL
        SET @res = @res + N' Int. ' + LTRIM(RTRIM(@interior));
    SET @res = @res + N', ' + LTRIM(RTRIM(@distrito)) + N', ' + LTRIM(RTRIM(@provincia)) + N', ' + LTRIM(RTRIM(@pais));
    IF NULLIF(LTRIM(RTRIM(ISNULL(@codigo_postal, ''))), '') IS NOT NULL
        SET @res = @res + N' (' + LTRIM(RTRIM(@codigo_postal)) + N')';
    RETURN LEFT(@res, 300);
END
GO

-- ==============================================================================
-- 5. PROCEDIMIENTOS ALMACENADOS DE CONFIGURACIÓN (CERO IMPACTO EN INVENTARIO)
-- ==============================================================================

-- 5.1 Listado Paginado con filtros por nombre/código, tipo, estado y ubicación
CREATE OR ALTER PROCEDURE dbo.sp_config_listar_almacenes
    @search    NVARCHAR(200) = NULL,
    @tipo      VARCHAR(20)   = 'TODOS', -- TODOS | ALMACEN | LOCAL
    @estado    VARCHAR(20)   = 'TODOS', -- TODOS | ACTIVO | INACTIVO
    @ubicacion NVARCHAR(150) = NULL,    -- filtro por distrito / provincia / país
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
    SET @tipo = UPPER(LTRIM(RTRIM(ISNULL(@tipo, 'TODOS'))));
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
        COUNT(1) OVER() AS total_registros
    FROM dbo.almacen_ubicaciones u
    LEFT JOIN dbo.almacen_ubicacion_direcciones dp
        ON dp.ubicacion_id = u.id AND dp.es_principal = 1 AND dp.activo = 1
    LEFT JOIN dbo.usuarios ue ON ue.id = u.actualizado_por
    WHERE (@tipo = 'TODOS' OR u.tipo = @tipo)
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

-- 5.2 Detalle Completo de Almacén/Local (incluye direcciones + historial de cambios en 1 solo viaje)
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
            SELECT
                d.id,
                d.etiqueta,
                d.es_principal AS esPrincipal,
                d.calle,
                d.numero,
                d.interior,
                d.referencia,
                d.distrito,
                d.provincia,
                d.pais,
                d.codigo_postal AS codigoPostal,
                d.activo
            FROM dbo.almacen_ubicacion_direcciones d
            WHERE d.ubicacion_id = u.id AND d.activo = 1
            ORDER BY d.es_principal DESC, d.id ASC
            FOR JSON PATH
        ), '[]') AS direcciones_json,
        ISNULL((
            SELECT TOP 50
                h.id,
                h.accion,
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

-- 5.3 Actualizar Nombre y Direcciones de Almacén/Local (transaccional, con historial y sin tocar stock)
CREATE OR ALTER PROCEDURE dbo.sp_config_actualizar_almacen
    @ubicacion_id     INT,
    @nombre           NVARCHAR(150),
    @tipo             VARCHAR(20),
    @alcance          VARCHAR(30)   = 'SEDE_CUSCO',
    @responsable      NVARCHAR(150) = NULL,
    @activo           BIT           = 1,
    @direcciones_json NVARCHAR(MAX),
    @usuario_id       NVARCHAR(36)  = NULL,
    @ip_address       VARCHAR(45)   = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_ubicaciones WHERE id = @ubicacion_id)
        THROW 51080, N'El almacén o local solicitado no existe.', 1;

    SET @nombre = LTRIM(RTRIM(ISNULL(@nombre, '')));
    SET @tipo = UPPER(LTRIM(RTRIM(ISNULL(@tipo, 'ALMACEN'))));
    SET @alcance = UPPER(LTRIM(RTRIM(ISNULL(@alcance, 'SEDE_CUSCO'))));
    SET @responsable = NULLIF(LTRIM(RTRIM(ISNULL(@responsable, ''))), '');

    IF LEN(@nombre) < 3
        THROW 51081, N'El nombre del almacén o local es obligatorio y debe tener al menos 3 caracteres.', 1;

    IF @tipo NOT IN ('ALMACEN', 'LOCAL')
        THROW 51082, N'El tipo debe ser ALMACEN o LOCAL.', 1;

    -- Validar que el nombre no se duplique con otro almacén/local activo (case-insensitive)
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

    -- Formatear nueva dirección principal para sincronizar resumen en almacen_ubicaciones
    DECLARE @nueva_dir_resumen NVARCHAR(300);
    SELECT TOP 1
        @nueva_dir_resumen = dbo.fn_config_formatear_direccion(calle, numero, interior, distrito, provincia, pais, codigo_postal)
    FROM @dirs
    WHERE es_principal = 1;

    -- Capturar snapshot anterior para historial inmutable
    DECLARE @old_nombre NVARCHAR(150), @old_dir NVARCHAR(300), @old_activo BIT, @old_json NVARCHAR(MAX);
    SELECT @old_nombre = nombre, @old_dir = direccion, @old_activo = activo
    FROM dbo.almacen_ubicaciones WHERE id = @ubicacion_id;

    SET @old_json = (
        SELECT
            u.nombre, u.tipo, u.alcance, u.responsable, u.activo, u.direccion AS direccionPrincipal,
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
        UPDATE dbo.almacen_ubicaciones
        SET nombre = @nombre,
            tipo = @tipo,
            alcance = @alcance,
            responsable = @responsable,
            direccion = @nueva_dir_resumen,
            activo = ISNULL(@activo, 1),
            actualizado_por = @usuario_uid,
            updated_at = GETDATE()
        WHERE id = @ubicacion_id;

        -- Desactivar temporalmente todas las direcciones previas (sin eliminación física) para evitar conflicto en UX_almacen_dir_principal
        UPDATE dbo.almacen_ubicacion_direcciones
        SET activo = 0, es_principal = 0, updated_at = GETDATE()
        WHERE ubicacion_id = @ubicacion_id;

        -- Actualizar direcciones existentes que permanecen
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

        -- Insertar nuevas direcciones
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
                u.nombre, u.tipo, u.alcance, u.responsable, u.activo, u.direccion AS direccionPrincipal,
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

-- 5.4 Crear nuevo Almacén o Local con direcciones estructuradas e historial inicial
CREATE OR ALTER PROCEDURE dbo.sp_config_crear_almacen
    @codigo           VARCHAR(20),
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

    SET @codigo = UPPER(LTRIM(RTRIM(ISNULL(@codigo, ''))));
    SET @nombre = LTRIM(RTRIM(ISNULL(@nombre, '')));
    SET @tipo = UPPER(LTRIM(RTRIM(ISNULL(@tipo, 'ALMACEN'))));
    SET @alcance = UPPER(LTRIM(RTRIM(ISNULL(@alcance, 'SEDE_CUSCO'))));
    SET @responsable = NULLIF(LTRIM(RTRIM(ISNULL(@responsable, ''))), '');

    IF LEN(@codigo) < 3 OR @codigo LIKE '%[^A-Z0-9_-]%'
        THROW 51088, N'El código es obligatorio (mínimo 3 caracteres alfanuméricos, guiones o guion bajo).', 1;

    IF LEN(@nombre) < 3
        THROW 51081, N'El nombre del almacén o local es obligatorio y debe tener al menos 3 caracteres.', 1;

    IF @tipo NOT IN ('ALMACEN', 'LOCAL')
        THROW 51082, N'El tipo debe ser ALMACEN o LOCAL.', 1;

    IF EXISTS (SELECT 1 FROM dbo.almacen_ubicaciones WHERE codigo = @codigo)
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

    DECLARE @dir_resumen NVARCHAR(300);
    SELECT TOP 1 @dir_resumen = dbo.fn_config_formatear_direccion(calle, numero, interior, distrito, provincia, pais, codigo_postal)
    FROM @dirs WHERE es_principal = 1;

    DECLARE @usuario_uid UNIQUEIDENTIFIER = TRY_CONVERT(UNIQUEIDENTIFIER, @usuario_id);
    IF @usuario_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE id = @usuario_uid)
        SET @usuario_uid = NULL;

    DECLARE @nuevo_id INT;

    BEGIN TRANSACTION;
    BEGIN TRY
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
            @new_json, N'Registro inicial de ' + @tipo + N': "' + @nombre + N'".', @ip_address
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

PRINT 'Migración 042_configuracion_almacenes_locales aplicada correctamente en DBCIPBeneficios.';
GO
