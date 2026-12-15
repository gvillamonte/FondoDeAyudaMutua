-- ============================================================
-- 053_usuarios_rol_id_fk.sql
-- Normaliza dbo.usuarios reemplazando la columna de texto `rol`
-- por `rol_id INT NOT NULL` con clave foranea `FK_usuarios_roles`
-- apuntando a `dbo.roles(id)`.
-- ============================================================

USE DBCIPBeneficios;
GO

SET XACT_ABORT ON;
GO

BEGIN TRANSACTION;

-- 1. Agregar columna rol_id si aun no existe
IF COL_LENGTH('dbo.usuarios', 'rol_id') IS NULL
BEGIN
    ALTER TABLE dbo.usuarios ADD rol_id INT NULL;
END
GO

-- 2. Poblar rol_id desde dbo.roles.id cruzando usuarios.rol = roles.codigo
IF COL_LENGTH('dbo.usuarios', 'rol') IS NOT NULL
BEGIN
    UPDATE u
    SET u.rol_id = r.id
    FROM dbo.usuarios u
    INNER JOIN dbo.roles r ON r.codigo = LTRIM(RTRIM(u.rol))
    WHERE u.rol_id IS NULL;
END
GO

-- 3. Validar que ningun usuario haya quedado sin rol_id valido
IF EXISTS (SELECT 1 FROM dbo.usuarios WHERE rol_id IS NULL)
BEGIN
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    THROW 50001, 'Existen registros en dbo.usuarios sin rol_id valido en dbo.roles. Migracion abortada.', 1;
END
GO

-- 4. Hacer rol_id NOT NULL
ALTER TABLE dbo.usuarios ALTER COLUMN rol_id INT NOT NULL;
GO

-- 5. Crear Foreign Key hacia dbo.roles(id)
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'FK_usuarios_roles')
BEGIN
    ALTER TABLE dbo.usuarios
    ADD CONSTRAINT FK_usuarios_roles
        FOREIGN KEY (rol_id) REFERENCES dbo.roles(id);
END
GO

-- 6. Crear indice en dbo.usuarios(rol_id)
IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE object_id = OBJECT_ID('dbo.usuarios') AND name = 'IX_usuarios_rol_id'
)
BEGIN
    CREATE NONCLUSTERED INDEX IX_usuarios_rol_id ON dbo.usuarios(rol_id);
END
GO

-- 7. Eliminar indices, defaults y checks que dependan de dbo.usuarios.rol y eliminar la columna obsoleta
IF COL_LENGTH('dbo.usuarios', 'rol') IS NOT NULL
BEGIN
    DECLARE @dropSql NVARCHAR(MAX) = N'';

    SELECT @dropSql = @dropSql +
        N'DROP INDEX ' + QUOTENAME(i.name) + N' ON dbo.usuarios;' + CHAR(13) + CHAR(10)
    FROM sys.indexes i
    INNER JOIN sys.index_columns ic ON i.object_id = ic.object_id AND i.index_id = ic.index_id
    INNER JOIN sys.columns c ON ic.object_id = c.object_id AND ic.column_id = c.column_id
    WHERE i.object_id = OBJECT_ID('dbo.usuarios')
      AND c.name = 'rol'
      AND i.is_primary_key = 0
      AND i.is_unique_constraint = 0;

    SELECT @dropSql = @dropSql +
        N'ALTER TABLE dbo.usuarios DROP CONSTRAINT ' + QUOTENAME(dc.name) + N';' + CHAR(13) + CHAR(10)
    FROM sys.default_constraints dc
    INNER JOIN sys.columns c ON dc.parent_object_id = c.object_id AND dc.parent_column_id = c.column_id
    WHERE dc.parent_object_id = OBJECT_ID('dbo.usuarios') AND c.name = 'rol';

    SELECT @dropSql = @dropSql +
        N'ALTER TABLE dbo.usuarios DROP CONSTRAINT ' + QUOTENAME(cc.name) + N';' + CHAR(13) + CHAR(10)
    FROM sys.check_constraints cc
    WHERE cc.parent_object_id = OBJECT_ID('dbo.usuarios') AND cc.definition LIKE '%rol%';

    IF LEN(@dropSql) > 0
        EXEC sp_executesql @dropSql;

    ALTER TABLE dbo.usuarios DROP COLUMN rol;
END
GO

IF @@TRANCOUNT > 0
    COMMIT TRANSACTION;
GO
