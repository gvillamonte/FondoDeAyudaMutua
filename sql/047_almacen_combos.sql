-- ==============================================================================
-- MIGRACIÓN 047: Módulo Almacén — Combos (Kits / Paquetes) e Integración Distintivos
-- Base de datos: DBCIPBeneficios (SQL Server)
-- Estándares:
--   - PK numérica INT IDENTITY(1,1) en todas las tablas nuevas
--   - Normalización estricta 3FN: almacen_combos + almacen_combo_componentes
--   - Relación FK real con almacen_productos, almacen_categorias y distintivo_entregas
--   - Código correlativo COMBO-000001 en almacen_secuencias
--   - Sin modificar lógica de productos individuales, ingresos ni mermas
-- Idempotente: puede re-ejecutarse múltiples veces sin error.
-- ==============================================================================

USE DBCIPBeneficios;
GO

SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

-- ==============================================================================
-- 1. TABLAS NORMALIZADAS DE COMBOS (3FN)
-- ==============================================================================

IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.almacen_combos') AND type = 'U')
BEGIN
    CREATE TABLE dbo.almacen_combos (
        id                   INT IDENTITY(1,1) NOT NULL,
        codigo               VARCHAR(30)       NOT NULL,
        nombre               NVARCHAR(200)     NOT NULL,
        descripcion          NVARCHAR(1000)    NULL,
        categoria_id         INT               NULL,
        precio_compra_manual DECIMAL(12,2)     NULL,
        precio_venta_manual  DECIMAL(12,2)     NULL,
        activo               BIT               NOT NULL CONSTRAINT DF_almacen_combos_activo DEFAULT (1),
        motivo_baja          NVARCHAR(500)     NULL,
        fecha_baja           DATETIME2         NULL,
        dado_de_baja_por     UNIQUEIDENTIFIER  NULL,
        creado_por           UNIQUEIDENTIFIER  NULL,
        actualizado_por      UNIQUEIDENTIFIER  NULL,
        created_at           DATETIME2         NOT NULL CONSTRAINT DF_almacen_combos_created DEFAULT (GETDATE()),
        updated_at           DATETIME2         NOT NULL CONSTRAINT DF_almacen_combos_updated DEFAULT (GETDATE()),

        CONSTRAINT PK_almacen_combos PRIMARY KEY CLUSTERED (id),
        CONSTRAINT UQ_almacen_combos_codigo UNIQUE (codigo),
        CONSTRAINT UQ_almacen_combos_nombre UNIQUE (nombre),
        CONSTRAINT CK_almacen_combos_precios CHECK (
            (precio_compra_manual IS NULL OR precio_compra_manual >= 0) AND
            (precio_venta_manual IS NULL OR precio_venta_manual >= 0)
        ),
        CONSTRAINT FK_almacen_combos_almacen_categorias
            FOREIGN KEY (categoria_id) REFERENCES dbo.almacen_categorias(id),
        CONSTRAINT FK_almacen_combos_usuario_creador
            FOREIGN KEY (creado_por) REFERENCES dbo.usuarios(id),
        CONSTRAINT FK_almacen_combos_usuario_editor
            FOREIGN KEY (actualizado_por) REFERENCES dbo.usuarios(id),
        CONSTRAINT FK_almacen_combos_usuario_baja
            FOREIGN KEY (dado_de_baja_por) REFERENCES dbo.usuarios(id)
    );

    CREATE INDEX IX_almacen_combos_activo ON dbo.almacen_combos (activo, nombre);
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.almacen_combo_componentes') AND type = 'U')
BEGIN
    CREATE TABLE dbo.almacen_combo_componentes (
        id          INT IDENTITY(1,1) NOT NULL,
        combo_id    INT               NOT NULL,
        producto_id INT               NOT NULL,
        cantidad    DECIMAL(14,4)     NOT NULL,
        created_at  DATETIME2         NOT NULL CONSTRAINT DF_almacen_cc_created DEFAULT (GETDATE()),
        updated_at  DATETIME2         NOT NULL CONSTRAINT DF_almacen_cc_updated DEFAULT (GETDATE()),

        CONSTRAINT PK_almacen_combo_componentes PRIMARY KEY CLUSTERED (id),
        CONSTRAINT UQ_almacen_combo_comp UNIQUE (combo_id, producto_id),
        CONSTRAINT CK_almacen_combo_comp_cant CHECK (cantidad > 0),
        CONSTRAINT FK_almacen_combo_componentes_almacen_combos
            FOREIGN KEY (combo_id) REFERENCES dbo.almacen_combos(id) ON DELETE CASCADE,
        CONSTRAINT FK_almacen_combo_componentes_almacen_productos
            FOREIGN KEY (producto_id) REFERENCES dbo.almacen_productos(id)
    );

    CREATE INDEX IX_almacen_combo_comp_combo ON dbo.almacen_combo_componentes (combo_id);
    CREATE INDEX IX_almacen_combo_comp_producto ON dbo.almacen_combo_componentes (producto_id);
END
GO

-- ==============================================================================
-- 2. EXTENSIÓN DE DISTINTIVO PARA TRAZABILIDAD DE COMBOS ENTREGADOS
-- ==============================================================================

IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'distintivo_entregas' AND COLUMN_NAME = 'combo_id')
BEGIN
    ALTER TABLE dbo.distintivo_entregas ADD
        combo_id       INT NULL,
        combo_cantidad INT NULL;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'FK_distintivo_entregas_almacen_combos')
BEGIN
    ALTER TABLE dbo.distintivo_entregas ADD
        CONSTRAINT FK_distintivo_entregas_almacen_combos
            FOREIGN KEY (combo_id) REFERENCES dbo.almacen_combos(id);
END
GO

IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'distintivo_entrega_items' AND COLUMN_NAME = 'combo_id')
BEGIN
    ALTER TABLE dbo.distintivo_entrega_items ADD
        combo_id INT NULL;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'FK_distintivo_entrega_items_almacen_combos')
BEGIN
    ALTER TABLE dbo.distintivo_entrega_items ADD
        CONSTRAINT FK_distintivo_entrega_items_almacen_combos
            FOREIGN KEY (combo_id) REFERENCES dbo.almacen_combos(id);
END
GO

-- ==============================================================================
-- 3. SECUENCIA CORRELATIVA COMBO-000001
-- ==============================================================================

IF EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID('dbo.almacen_secuencias') AND type = 'U')
BEGIN
    IF NOT EXISTS (SELECT 1 FROM dbo.almacen_secuencias WHERE clave = 'COMBO')
    BEGIN
        INSERT INTO dbo.almacen_secuencias (clave, prefijo, ultimo_numero, longitud_correlativo)
        VALUES ('COMBO', 'COMBO', 0, 6);
    END
END
GO
