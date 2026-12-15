import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import * as sql from 'mssql';
import { LegacyService } from '../legacy/legacy.service';

export interface FraccionamientoResponse {
  colegiado: {
    id: string;
    cip: string;
    dni: string;
    nombres: string;
    apellidoPaterno: string;
    apellidoMaterno: string;
    nombreCompleto: string;
    estadoColegiatura: string;
    habilitado: boolean;
    fechaUltimoPago: string | null;
    fechaHabilitado: string | null;
    capitulo: string;
    telefono: string;
    email: string;
    direccion: string;
    fechaIngreso: string | null;
  };
  cuotas: {
    cuotaId: string;
    anio: number;
    mes: number;
    monto: number;
    estadoPago: string;
    fechaVencimiento: string | null;
    fechaPago: string | null;
    comprobante: string;
    observaciones: string;
  }[];
  resumenDeuda: {
    mesInicialDeuda: string;
    mesFinalDeuda: string;
    totalCuotasPendientes: number;
    deudaPorAportes: number;
    deudaPorMultas: number;
    deudaTotal: number;
    fechaUltimoPago: string | null;
    fechaHabilitado: string | null;
  };
}

@Injectable()
export class TesoreriaService {
  private readonly logger = new Logger(TesoreriaService.name);

  constructor(private legacyService: LegacyService) {}

  async getDatosFraccionamiento(colegiadoId: string): Promise<FraccionamientoResponse> {
    if (!this.legacyService.databaseAvailable) {
      throw new NotFoundException('Base de datos no disponible');
    }

    const colegiado = await this.legacyService.getColegiadoById(colegiadoId);
    const cuotasRaw = await this.legacyService.getCuotasColegiado(colegiadoId);

    const cuotas = cuotasRaw.map((c: any) => ({
      cuotaId: String(c.CUOTA_ID),
      anio: Number(c.ANIO),
      mes: Number(c.MES),
      monto: Number(c.MONTO),
      estadoPago: c.ESTADO_PAGO,
      fechaVencimiento: c.FECHA_VENCIMIENTO
        ? new Date(c.FECHA_VENCIMIENTO).toISOString()
        : null,
      fechaPago: c.FECHA_PAGO ? new Date(c.FECHA_PAGO).toISOString() : null,
      comprobante: c.COMPROBANTE || '',
      observaciones: c.OBSERVACIONES || '',
    }));

    const cuotasPendientes = cuotas.filter((c) => c.estadoPago === 'PENDIENTE');
    const cuotasPagadas = cuotas.filter((c) => c.estadoPago === 'PAGADO');

    let mesInicialDeuda = '';
    let mesFinalDeuda = '';

    if (cuotasPendientes.length > 0) {
      const ordenadas = [...cuotasPendientes].sort(
        (a, b) => a.anio * 100 + a.mes - (b.anio * 100 + b.mes),
      );
      const primera = ordenadas[0];
      const ultima = ordenadas[ordenadas.length - 1];
      mesInicialDeuda = `${String(primera.mes).padStart(2, '0')}-${primera.anio}`;
      mesFinalDeuda = `${String(ultima.mes).padStart(2, '0')}-${ultima.anio}`;
    }

    const multasPendientes = cuotasPendientes.filter((c) =>
      String(c.observaciones || '').toUpperCase().includes('MULTA'),
    );
    const deudaPorMultas = multasPendientes.reduce((sum, c) => sum + c.monto, 0);
    const deudaPorAportes = cuotasPendientes
      .filter((c) => !String(c.observaciones || '').toUpperCase().includes('MULTA'))
      .reduce((sum, c) => sum + c.monto, 0);
    const deudaTotal = deudaPorAportes + deudaPorMultas;

    const nombreCompleto = `${colegiado.APELLIDO_PATERNO} ${colegiado.APELLIDO_MATERNO || ''}, ${colegiado.NOMBRES}`.trim();

    return {
      colegiado: {
        id: String(colegiado.COLEGIADO_ID),
        cip: colegiado.NUM_COLEGIATURA,
        dni: colegiado.DNI,
        nombres: colegiado.NOMBRES,
        apellidoPaterno: colegiado.APELLIDO_PATERNO,
        apellidoMaterno: colegiado.APELLIDO_MATERNO || '',
        nombreCompleto,
        estadoColegiatura: colegiado.ESTADO_COLEGIATURA,
        habilitado: Number(colegiado.HABILITADO) === 1,
        fechaUltimoPago: colegiado.FECHA_ULTIMO_PAGO
          ? new Date(colegiado.FECHA_ULTIMO_PAGO).toISOString()
          : null,
        fechaHabilitado: colegiado.FECHA_HABILITADO
          ? new Date(colegiado.FECHA_HABILITADO).toISOString()
          : null,
        capitulo: colegiado.ESPECIALIDAD || '',
        telefono: colegiado.TELEFONO || '',
        email: colegiado.EMAIL || '',
        direccion: colegiado.DIRECCION || '',
        fechaIngreso: colegiado.FECHA_INGRESO
          ? new Date(colegiado.FECHA_INGRESO).toISOString()
          : null,
      },
      cuotas,
      resumenDeuda: {
        mesInicialDeuda,
        mesFinalDeuda,
        totalCuotasPendientes: cuotasPendientes.length,
        deudaPorAportes: Number(deudaPorAportes.toFixed(2)),
        deudaPorMultas: Number(deudaPorMultas.toFixed(2)),
        deudaTotal: Number(deudaTotal.toFixed(2)),
        fechaUltimoPago: colegiado.FECHA_ULTIMO_PAGO
          ? new Date(colegiado.FECHA_ULTIMO_PAGO).toISOString()
          : null,
        fechaHabilitado: colegiado.FECHA_HABILITADO
          ? new Date(colegiado.FECHA_HABILITADO).toISOString()
          : null,
      },
    };
  }

  async searchColegiadosForFraccionamiento(search: string) {
    return this.legacyService.searchColegiados({
      search,
      page: 1,
      limit: 10,
    });
  }

  async debugTableColumns(tableName: string) {
    return this.legacyService.getTableColumns(tableName);
  }

  async debugSearchColumns(keyword: string) {
    return this.legacyService.debugSearchColumns(keyword);
  }

  async listarFraccionamientos(params: {
    search?: string;
    estado?: string;
    capitulo?: string;
    fechaDesde?: string;
    fechaHasta?: string;
    page?: number;
    limit?: number;
  }) {
    if (!this.legacyService.databaseAvailable) {
      throw new NotFoundException('Base de datos de padrón no disponible');
    }

    const search = (params.search || '').trim();
    const estado = (params.estado || '').trim();
    const capitulo = (params.capitulo || '').trim();
    const fechaDesde = (params.fechaDesde || '').trim();
    const fechaHasta = (params.fechaHasta || '').trim();
    const page = Math.max(1, Number(params.page) || 1);
    const limit = Math.min(100, Math.max(10, Number(params.limit) || 25));
    const offset = (page - 1) * limit;

    const whereParts: string[] = ['1=1'];
    const queryParams: { name: string; type: any; value: any }[] = [];

    if (search) {
      whereParts.push(`(
        LTRIM(RTRIM(c.cCodigoCIP)) LIKE @search
        OR LTRIM(RTRIM(ISNULL(doc.cDocumentoIdentidad, ''))) LIKE @search
        OR LTRIM(RTRIM(ISNULL(p.cNombres, '') + ' ' + ISNULL(p.cApPaterno, '') + ' ' + ISNULL(p.cApMaterno, ''))) LIKE @search
        OR LTRIM(RTRIM(ISNULL(p.cApPaterno, '') + ' ' + ISNULL(p.cApMaterno, '') + ' ' + ISNULL(p.cNombres, ''))) LIKE @search
      )`);
      queryParams.push({ name: 'search', type: sql.VarChar, value: `%${search}%` });
    }

    if (estado) {
      whereParts.push(`LTRIM(RTRIM(ISNULL(f.cConsValorEstado, ''))) = @estado`);
      queryParams.push({ name: 'estado', type: sql.VarChar, value: estado });
    }

    if (capitulo) {
      whereParts.push(`LTRIM(RTRIM(ISNULL(cap.cNombreCap, ''))) = @capitulo`);
      queryParams.push({ name: 'capitulo', type: sql.VarChar, value: capitulo });
    }

    if (fechaDesde) {
      whereParts.push(`f.dFechaFraccionamiento >= TRY_CONVERT(DATE, @fechaDesde)`);
      queryParams.push({ name: 'fechaDesde', type: sql.VarChar, value: fechaDesde });
    }

    if (fechaHasta) {
      whereParts.push(`f.dFechaFraccionamiento < DATEADD(DAY, 1, TRY_CONVERT(DATE, @fechaHasta))`);
      queryParams.push({ name: 'fechaHasta', type: sql.VarChar, value: fechaHasta });
    }

    const whereClause = whereParts.join(' AND ');

    const baseFrom = `
      FROM TFraccionamiento f
      INNER JOIN TColegiado c ON c.nIdColegiado = f.nIdColegiado
      INNER JOIN TPersona p ON p.nIdPersona = c.nIdPersona
      LEFT JOIN (
        SELECT nIdPersona, LTRIM(RTRIM(cDocumentoIdentidad)) AS cDocumentoIdentidad,
          ROW_NUMBER() OVER (
            PARTITION BY nIdPersona
            ORDER BY CASE WHEN cConsValorTipoDocIdentidad = '1' THEN 1 ELSE 9 END, nIdDocumentoPersona DESC
          ) AS rn
        FROM TDocumentoPersona
        WHERE cConsValorTipoDocIdentidad IN ('1', '4', '7')
      ) doc ON doc.nIdPersona = p.nIdPersona AND doc.rn = 1
      LEFT JOIN (
        SELECT nIdColegiado, MAX(nIdCapitulo) AS nIdCapitulo
        FROM TColegiadoCapitulo
        GROUP BY nIdColegiado
      ) cc ON cc.nIdColegiado = c.nIdColegiado
      LEFT JOIN TCapitulo cap ON cap.nIdCapitulo = cc.nIdCapitulo
      LEFT JOIN TConstante ef ON ef.nConsCod = 1031
        AND LTRIM(RTRIM(ef.cConsValor)) = LTRIM(RTRIM(f.cConsValorEstado))
      OUTER APPLY (
        SELECT TOP 1 fc.dFechaVencimiento AS proximaFechaPago, fc.nMonto AS proximoMontoPago
        FROM TFraccionamientoCalen fc
        WHERE fc.nIdFraccionamiento = f.nIdFraccionamiento
          AND ISNULL(fc.bEstado, 0) = 0
        ORDER BY fc.nNroCuota ASC, fc.dFechaVencimiento ASC
      ) prox
    `;

    const [itemsRows, countRows, resumenRows, capitulosRows] = await Promise.all([
      this.legacyService.runReadOnlyQuery<any>(
        `SELECT
          f.nIdFraccionamiento,
          c.nIdColegiado,
          LTRIM(RTRIM(ISNULL(c.cCodigoCIP, ''))) AS cip,
          LTRIM(RTRIM(ISNULL(doc.cDocumentoIdentidad, ''))) AS dni,
          LTRIM(RTRIM(ISNULL(p.cApPaterno, '') + ' ' + ISNULL(p.cApMaterno, '') + ', ' + ISNULL(p.cNombres, ''))) AS nombreCompleto,
          LTRIM(RTRIM(ISNULL(cap.cNombreCap, ''))) AS capitulo,
          LTRIM(RTRIM(ISNULL(f.cConsValorEstado, ''))) AS estadoCodigo,
          COALESCE(ef.cConsDescripcion, f.cConsValorEstado) AS estadoDesc,
          f.dFechaFraccionamiento,
          f.nPorcentajeInicial,
          f.cMesInicialDeuda,
          f.cMesFinalDeuda,
          f.nNroCuotas,
          f.nNroCuotasPagadas,
          f.nDeudaAportes,
          f.nDeudaMultas,
          LTRIM(RTRIM(ISNULL(f.cCentroLabores, ''))) AS centroLabores,
          LTRIM(RTRIM(ISNULL(f.cObservacion, ''))) AS observacion,
          prox.proximaFechaPago,
          prox.proximoMontoPago
        ${baseFrom}
        WHERE ${whereClause}
        ORDER BY CASE WHEN LTRIM(RTRIM(f.cConsValorEstado)) = '0' THEN 0 ELSE 1 END,
                 f.dFechaFraccionamiento DESC,
                 f.nIdFraccionamiento DESC
        OFFSET ${offset} ROWS FETCH NEXT ${limit} ROWS ONLY`,
        queryParams,
      ),
      this.legacyService.runReadOnlyQuery<any>(
        `SELECT COUNT(*) AS total ${baseFrom} WHERE ${whereClause}`,
        queryParams,
      ),
      this.legacyService.runReadOnlyQuery<any>(
        `SELECT
          COUNT(*) AS totalGeneral,
          SUM(CASE WHEN LTRIM(RTRIM(ISNULL(f.cConsValorEstado, ''))) = '0' THEN 1 ELSE 0 END) AS vigentes,
          SUM(CASE WHEN LTRIM(RTRIM(ISNULL(f.cConsValorEstado, ''))) = '1' THEN 1 ELSE 0 END) AS cancelados,
          SUM(CASE WHEN LTRIM(RTRIM(ISNULL(f.cConsValorEstado, ''))) = '2' THEN 1 ELSE 0 END) AS anulados,
          SUM(CASE WHEN LTRIM(RTRIM(ISNULL(f.cConsValorEstado, ''))) = '0' THEN ISNULL(f.nDeudaAportes, 0) + ISNULL(f.nDeudaMultas, 0) ELSE 0 END) AS montoTotalVigente
        FROM TFraccionamiento f`,
      ),
      this.legacyService.runReadOnlyQuery<any>(
        `SELECT DISTINCT LTRIM(RTRIM(cap.cNombreCap)) AS nombre
         FROM TFraccionamiento f
         INNER JOIN TColegiadoCapitulo cc ON cc.nIdColegiado = f.nIdColegiado
         INNER JOIN TCapitulo cap ON cap.nIdCapitulo = cc.nIdCapitulo
         WHERE LTRIM(RTRIM(ISNULL(cap.cNombreCap, ''))) <> ''
         ORDER BY nombre ASC`,
      ),
    ]);

    const total = Number(countRows?.[0]?.total || 0);
    const resRow = resumenRows?.[0] || {};

    return {
      items: (itemsRows || []).map((r: any) => {
        const deudaAportes = Number(r.nDeudaAportes || 0);
        const deudaMultas = Number(r.nDeudaMultas || 0);
        return {
          idFraccionamiento: Number(r.nIdFraccionamiento),
          colegiadoId: String(r.nIdColegiado),
          cip: String(r.cip || ''),
          dni: String(r.dni || ''),
          nombreCompleto: String(r.nombreCompleto || ''),
          capitulo: String(r.capitulo || ''),
          estadoCodigo: String(r.estadoCodigo || ''),
          estadoDesc: String(r.estadoDesc || ''),
          fechaFraccionamiento: r.dFechaFraccionamiento
            ? new Date(r.dFechaFraccionamiento).toISOString().slice(0, 10)
            : null,
          porcentajeInicial: Number(r.nPorcentajeInicial || 0),
          mesInicialDeuda: r.cMesInicialDeuda ? String(r.cMesInicialDeuda) : null,
          mesFinalDeuda: r.cMesFinalDeuda ? String(r.cMesFinalDeuda) : null,
          nroCuotas: Number(r.nNroCuotas || 0),
          nroCuotasPagadas: Number(r.nNroCuotasPagadas || 0),
          deudaAportes,
          deudaMultas,
          deudaTotal: Number((deudaAportes + deudaMultas).toFixed(2)),
          centroLabores: r.centroLabores ? String(r.centroLabores) : null,
          observacion: r.observacion ? String(r.observacion) : null,
          proximaFechaPago: r.proximaFechaPago
            ? new Date(r.proximaFechaPago).toISOString().slice(0, 10)
            : null,
          proximoMontoPago:
            r.proximoMontoPago !== null && r.proximoMontoPago !== undefined
              ? Number(r.proximoMontoPago)
              : null,
        };
      }),
      resumen: {
        totalGeneral: Number(resRow.totalGeneral || 0),
        vigentes: Number(resRow.vigentes || 0),
        cancelados: Number(resRow.cancelados || 0),
        anulados: Number(resRow.anulados || 0),
        montoTotalVigente: Number(Number(resRow.montoTotalVigente || 0).toFixed(2)),
      },
      capitulos: (capitulosRows || []).map((c: any) => String(c.nombre)),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async obtenerCuotasFraccionamiento(idFraccionamiento: number) {
    if (!this.legacyService.databaseAvailable) {
      throw new NotFoundException('Base de datos de padrón no disponible');
    }

    const rows = await this.legacyService.runReadOnlyQuery<any>(
      `SELECT
        fc.nIdFraccionamientoCalen AS id,
        fc.nNroCuota AS nroCuota,
        LTRIM(RTRIM(ISNULL(fc.cDescripcion, ''))) AS descripcion,
        fc.nMonto AS monto,
        fc.nMontoPagado AS montoPagado,
        fc.dFechaVencimiento AS fechaVencimiento,
        fc.bEstado AS bEstado,
        v.dFechaVenta AS fechaPago,
        CASE
          WHEN v.cNroSerie IS NOT NULL AND v.cNroCorrelativo IS NOT NULL
          THEN LTRIM(RTRIM(v.cNroSerie)) + '-' + LTRIM(RTRIM(v.cNroCorrelativo))
          ELSE NULL
        END AS comprobante
      FROM TFraccionamientoCalen fc
      LEFT JOIN TVenta v ON v.nIdVenta = fc.nIdVenta
      WHERE fc.nIdFraccionamiento = @idFracc
      ORDER BY fc.nNroCuota ASC, fc.nIdFraccionamientoCalen ASC`,
      [{ name: 'idFracc', type: sql.Int, value: idFraccionamiento }],
    );

    return (rows || []).map((r: any) => ({
      id: Number(r.id),
      nroCuota: Number(r.nroCuota || 0),
      descripcion: String(r.descripcion || ''),
      monto: Number(r.monto || 0),
      montoPagado: Number(r.montoPagado || 0),
      fechaVencimiento: r.fechaVencimiento
        ? new Date(r.fechaVencimiento).toISOString().slice(0, 10)
        : null,
      fechaPago: r.fechaPago ? new Date(r.fechaPago).toISOString().slice(0, 10) : null,
      comprobante: r.comprobante ? String(r.comprobante) : null,
      pagado: Number(r.bEstado) === 1 || r.bEstado === true,
    }));
  }
}
