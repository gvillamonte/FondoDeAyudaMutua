import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { LegacyModule } from '../legacy/legacy.module';
import { AuditModule } from '../audit/audit.module';
import { AlmacenModule } from '../almacen/almacen.module';
import { DistintivoController } from './distintivo.controller';
import { DistintivoService } from './distintivo.service';
import { DistintivoEmailService } from './distintivo-email.service';
import { DistintivoReporteService } from './distintivo-reporte.service';

@Module({
  imports: [PrismaModule, LegacyModule, AuditModule, AlmacenModule],
  controllers: [DistintivoController],
  providers: [DistintivoService, DistintivoEmailService, DistintivoReporteService],
  exports: [DistintivoService, DistintivoEmailService, DistintivoReporteService],
})
export class DistintivoModule {}
