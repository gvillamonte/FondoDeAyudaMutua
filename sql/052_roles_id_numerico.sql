-- ============================================================
-- 052_roles_id_numerico.sql
-- Cambia dbo.roles.id de VARCHAR(50) a INT IDENTITY(1,1)
-- conservando el identificador textual en dbo.roles.codigo (UNIQUE)
-- para mantener compatibilidad con usuarios.rol y RBAC.
-- ============================================================

USE DBCIPBeneficios;
GO

SET XACT_ABORT ON;
GO

IF EXISTS (
    SELECT 1
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = 'dbo'
      AND TABLE_NAME = 'roles'
      AND COLUMN_NAME = 'id'
      AND DATA_TYPE <> 'int'
)
BEGIN
    BEGIN TRANSACTION;

    -- 1. Eliminar FKs que referencien dbo.roles si existieran
    DECLARE @dropFkSql NVARCHAR(MAX) = N'';
    SELECT @dropFkSql = @dropFkSql +
        N'ALTER TABLE ' + QUOTENAME(OBJECT_SCHEMA_NAME(parent_object_id)) + N'.' + QUOTENAME(OBJECT_NAME(parent_object_id)) +
        N' DROP CONSTRAINT ' + QUOTENAME(name) + N';' + CHAR(13) + CHAR(10)
    FROM sys.foreign_keys
    WHERE referenced_object_id = OBJECT_ID('dbo.roles');

    IF LEN(@dropFkSql) > 0
        EXEC sp_executesql @dropFkSql;

    -- 2. Crear nueva tabla dbo.roles_new con id INT IDENTITY(1,1) y codigo UNIQUE
    CREATE TABLE dbo.roles_new (
        id          INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_roles PRIMARY KEY,
        codigo      VARCHAR(50)       NOT NULL CONSTRAINT UQ_roles_codigo UNIQUE,
        nombre      VARCHAR(100)      NOT NULL,
        descripcion NVARCHAR(500)     NULL,
        modulos     NVARCHAR(MAX)     NOT NULL CONSTRAINT DF_roles_modulos DEFAULT ('[]'),
        activo      BIT               NOT NULL CONSTRAINT DF_roles_activo DEFAULT ((1)),
        created_at  DATETIME2         NOT NULL CONSTRAINT DF_roles_created_at DEFAULT (GETDATE()),
        updated_at  DATETIME2         NOT NULL CONSTRAINT DF_roles_updated_at DEFAULT (GETDATE())
    );

    -- 3. Migrar todos los registros conservando orden, fechas y datos intactos
    INSERT INTO dbo.roles_new (codigo, nombre, descripcion, modulos, activo, created_at, updated_at)
    SELECT
        LTRIM(RTRIM(id)) AS codigo,
        nombre,
        descripcion,
        modulos,
        activo,
        created_at,
        updated_at
    FROM dbo.roles
    ORDER BY id ASC;

    -- 4. Reemplazar tabla original por la nueva
    DROP TABLE dbo.roles;
    EXEC sp_rename 'dbo.roles_new', 'roles';

    COMMIT TRANSACTION;
    PRINT 'Migracion completada: dbo.roles.id ahora es INT IDENTITY(1,1) y codigo es VARCHAR(50) UNIQUE.';
END
ELSE
BEGIN
    PRINT 'dbo.roles.id ya es de tipo INT. No se requirieron cambios.';
END
GO
