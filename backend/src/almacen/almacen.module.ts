import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AuditModule } from '../audit/audit.module';
import { AlmacenController } from './almacen.controller';
import { AlmacenService } from './almacen.service';
import { BarcodeService } from './barcode.service';
import { MermasController } from './mermas.controller';
import { MermasService } from './mermas.service';
import { ConfigAlmacenesController } from './config-almacenes.controller';
import { ConfigAlmacenesService } from './config-almacenes.service';
import { IngresosController } from './ingresos.controller';
import { IngresosService } from './ingresos.service';
import { CombosController } from './combos.controller';
import { CombosService } from './combos.service';
import { LocalesController } from './locales.controller';
import { LocalesService } from './locales.service';
import { KardexController } from './kardex.controller';
import { KardexService } from './kardex.service';
import { TransferenciasController } from './transferencias.controller';
import { TransferenciasService } from './transferencias.service';

@Module({
  imports: [PrismaModule, AuditModule],
  controllers: [
    AlmacenController,
    MermasController,
    ConfigAlmacenesController,
    LocalesController,
    IngresosController,
    CombosController,
    KardexController,
    TransferenciasController,
  ],
  providers: [
    AlmacenService,
    BarcodeService,
    MermasService,
    ConfigAlmacenesService,
    LocalesService,
    IngresosService,
    CombosService,
    KardexService,
    TransferenciasService,
  ],
  exports: [
    AlmacenService,
    BarcodeService,
    MermasService,
    ConfigAlmacenesService,
    LocalesService,
    IngresosService,
    CombosService,
    KardexService,
    TransferenciasService,
  ],
})
export class AlmacenModule {}
