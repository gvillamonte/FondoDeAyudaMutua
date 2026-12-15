-- =============================================================================
-- MIGRACIÓN 051: ASIGNACIÓN DE SEDE / LOCAL A USUARIOS (dbo.usuarios.local_id)
-- Base de datos: DBCIPBeneficios (SQL Server)
-- Fecha: 2026-12-11
-- Descripción:
--   1. Agrega columna opcional local_id INT NULL a dbo.usuarios para vincular
--      cada cuenta de usuario a una Sede / Local de dbo.locales (NULL = acceso
--      multi-sede / sin sede fija para Administradores o Auditores).
--   2. Agrega FK_usuarios_locales -> dbo.locales(id) ON DELETE NO ACTION.
--   3. Agrega índice IX_usuarios_local_id.
-- =============================================================================

SET NOCOUNT ON;
GO

IF COL_LENGTH('dbo.usuarios', 'local_id') IS NULL
BEGIN
    ALTER TABLE dbo.usuarios
        ADD local_id INT NULL;
    PRINT 'Columna local_id agregada a dbo.usuarios.';
END
ELSE
BEGIN
    PRINT 'Columna local_id ya existe en dbo.usuarios.';
END
GO

IF NOT EXISTS (
    SELECT 1
    FROM sys.foreign_keys
    WHERE name = 'FK_usuarios_locales'
      AND parent_object_id = OBJECT_ID('dbo.usuarios')
)
BEGIN
    ALTER TABLE dbo.usuarios
        ADD CONSTRAINT FK_usuarios_locales
        FOREIGN KEY (local_id) REFERENCES dbo.locales(id)
        ON DELETE NO ACTION
        ON UPDATE NO ACTION;
    PRINT 'FK_usuarios_locales creada correctamente.';
END
GO

IF NOT EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE name = 'IX_usuarios_local_id'
      AND object_id = OBJECT_ID('dbo.usuarios')
)
BEGIN
    CREATE NONCLUSTERED INDEX IX_usuarios_local_id
        ON dbo.usuarios (local_id);
    PRINT 'Índice IX_usuarios_local_id creado correctamente.';
END
GO

PRINT 'Migración 051_usuarios_sede_local aplicada correctamente en DBCIPBeneficios.';
GO
