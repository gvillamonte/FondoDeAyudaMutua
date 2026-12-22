-- ==============================================================================
-- Migración 067: Gestión de Tickets / Vales por Usuario (Rangos e Individuales)
-- Fecha: 2026-12-21
-- Descripción:
--   Crea dbo.distintivo_usuario_tickets para que cada usuario registre sus
--   propios números de ticket (por rango o individuales) y el sistema los
--   asigne automáticamente en cada entrega. Los tickets USADOS quedan
--   bloqueados contra edición y eliminación.
-- ==============================================================================

SET NOCOUNT ON;
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

IF OBJECT_ID('dbo.distintivo_usuario_tickets', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.distintivo_usuario_tickets (
        id            INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        usuario_id    INT NOT NULL,
        numero_ticket VARCHAR(50) NOT NULL,
        numero_orden  BIGINT NULL,
        estado        VARCHAR(20) NOT NULL CONSTRAINT DF_distintivo_usuario_tickets_estado DEFAULT ('DISPONIBLE'),
        entrega_id    INT NULL,
        usado_at      DATETIME2 NULL,
        created_at    DATETIME2 NOT NULL CONSTRAINT DF_distintivo_usuario_tickets_created DEFAULT (GETDATE()),
        updated_at    DATETIME2 NOT NULL CONSTRAINT DF_distintivo_usuario_tickets_updated DEFAULT (GETDATE())
    );
END
GO

IF NOT EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE name = 'UQ_distintivo_usuario_tickets_numero'
      AND object_id = OBJECT_ID('dbo.distintivo_usuario_tickets')
)
BEGIN
    CREATE UNIQUE NONCLUSTERED INDEX UQ_distintivo_usuario_tickets_numero
        ON dbo.distintivo_usuario_tickets (numero_ticket);
END
GO

IF NOT EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE name = 'IX_distintivo_usuario_tickets_usuario_estado'
      AND object_id = OBJECT_ID('dbo.distintivo_usuario_tickets')
)
BEGIN
    CREATE NONCLUSTERED INDEX IX_distintivo_usuario_tickets_usuario_estado
        ON dbo.distintivo_usuario_tickets (usuario_id, estado, numero_orden, id);
END
GO
