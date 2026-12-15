-- ==============================================================================
-- MIGRACIÓN 046: Distintivo — Integración Dinámica con Productos de Almacén y Stock
-- Base de datos: DBCIPBeneficios (SQL Server)
-- Estándares:
--   - Relación FK real entre distintivo_entrega_items y almacen_productos
--   - Relación FK real con almacen_ubicaciones y almacen_movimientos (Kardex)
--   - Elimina restricción de solo 3 tipos fijos para permitir cualquier producto
--     registrado en el catálogo de Almacén (Morral, Calendario 2027, Beca, etc.)
-- Idempotente: puede re-ejecutarse múltiples veces sin error.
-- ==============================================================================

USE DBCIPBeneficios;
GO

SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

-- 1. Agregar almacén de despacho y bandera de descuento de stock en distintivo_entregas
IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'distintivo_entregas' AND COLUMN_NAME = 'almacen_id')
BEGIN
    ALTER TABLE dbo.distintivo_entregas ADD
        almacen_id     INT NULL,
        desconto_stock BIT NOT NULL CONSTRAINT DF_dist_ent_desc_stock DEFAULT (0);
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'FK_distintivo_entregas_almacen_ubicaciones')
BEGIN
    ALTER TABLE dbo.distintivo_entregas ADD
        CONSTRAINT FK_distintivo_entregas_almacen_ubicaciones
            FOREIGN KEY (almacen_id) REFERENCES dbo.almacen_ubicaciones(id);
END
GO

-- 2. Ampliar distintivo_entrega_items para referenciar productos reales de Almacén + Kardex
IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'distintivo_entrega_items' AND COLUMN_NAME = 'producto_id')
BEGIN
    ALTER TABLE dbo.distintivo_entrega_items ADD
        producto_id             INT         NULL,
        producto_codigo         VARCHAR(30) NULL,
        unidad_medida_id        INT         NULL,
        movimiento_salida_id    INT         NULL,
        movimiento_reversion_id INT         NULL;
END
GO

-- Reemplazar CHECK rígido de tipo_item para aceptar PRODUCTO_ALMACEN además de históricos
IF EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = 'CK_distintivo_item_tipo'
      AND parent_object_id = OBJECT_ID('dbo.distintivo_entrega_items')
)
BEGIN
    DECLARE @ckItem NVARCHAR(MAX);
    SELECT @ckItem = definition
    FROM sys.check_constraints
    WHERE name = 'CK_distintivo_item_tipo'
      AND parent_object_id = OBJECT_ID('dbo.distintivo_entrega_items');

    IF @ckItem NOT LIKE '%PRODUCTO_ALMACEN%'
    BEGIN
        ALTER TABLE dbo.distintivo_entrega_items DROP CONSTRAINT CK_distintivo_item_tipo;
        ALTER TABLE dbo.distintivo_entrega_items ADD
            CONSTRAINT CK_distintivo_item_tipo CHECK (
                tipo_item IN ('MORRAL', 'CALENDARIO', 'BECA_TARJETA_QR', 'PRODUCTO_ALMACEN')
            );
    END
END
GO

-- Permitir múltiples productos de almacén por entrega (reemplazar UQ por tipo_item)
IF EXISTS (
    SELECT 1 FROM sys.key_constraints
    WHERE name = 'UQ_distintivo_entrega_item_tipo'
      AND parent_object_id = OBJECT_ID('dbo.distintivo_entrega_items')
)
BEGIN
    ALTER TABLE dbo.distintivo_entrega_items DROP CONSTRAINT UQ_distintivo_entrega_item_tipo;
END
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = 'UX_distintivo_entrega_item_prod'
      AND object_id = OBJECT_ID('dbo.distintivo_entrega_items')
)
BEGIN
    CREATE UNIQUE INDEX UX_distintivo_entrega_item_prod
        ON dbo.distintivo_entrega_items (entrega_id, producto_id)
        WHERE producto_id IS NOT NULL;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'FK_distintivo_entrega_items_almacen_productos')
BEGIN
    ALTER TABLE dbo.distintivo_entrega_items ADD
        CONSTRAINT FK_distintivo_entrega_items_almacen_productos
            FOREIGN KEY (producto_id) REFERENCES dbo.almacen_productos(id);
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'FK_distintivo_entrega_items_sunat_unidades_medida')
BEGIN
    ALTER TABLE dbo.distintivo_entrega_items ADD
        CONSTRAINT FK_distintivo_entrega_items_sunat_unidades_medida
            FOREIGN KEY (unidad_medida_id) REFERENCES dbo.sunat_unidades_medida(id);
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'FK_distintivo_entrega_items_mov_salida')
BEGIN
    ALTER TABLE dbo.distintivo_entrega_items ADD
        CONSTRAINT FK_distintivo_entrega_items_mov_salida
            FOREIGN KEY (movimiento_salida_id) REFERENCES dbo.almacen_movimientos(id);
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'FK_distintivo_entrega_items_mov_reversion')
BEGIN
    ALTER TABLE dbo.distintivo_entrega_items ADD
        CONSTRAINT FK_distintivo_entrega_items_mov_reversion
            FOREIGN KEY (movimiento_reversion_id) REFERENCES dbo.almacen_movimientos(id);
END
GO
