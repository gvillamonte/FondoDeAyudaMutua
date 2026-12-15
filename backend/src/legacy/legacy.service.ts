import {
  Injectable,
  OnModuleInit,
  OnModuleDestroy,
  Logger,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as sql from 'mssql';
import {
  createLegacyPool,
  queryWithLegacyRetry,
  startLegacyKeepalive,
  closePoolSafely,
} from './legacy-sql.helper';

@Injectable()
export class LegacyService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LegacyService.name);
  private pool: sql.ConnectionPool | null = null;
  private isConnected = false;
  private keepaliveTimer: NodeJS.Timeout | null = null;

  constructor(private configService: ConfigService) {}

  async onModuleInit() {
    // No bloquear el arranque del servidor: si LEGACY_DB esta caido o mal
    // configurado, app.listen() no se ejecutaria y el puerto 3001 nunca
    // estaria disponible. La conexion se intenta en segundo plano.
    void this.connect();
    this.keepaliveTimer = startLegacyKeepalive(
      () => this.pingLegacy(),
      (error) => this.logger.warn(`Ping legacy fallo (${error.message}); se reintentara en el proximo ciclo`),
    );
  }

  async onModuleDestroy() {
    if (this.keepaliveTimer) {
      clearInterval(this.keepaliveTimer);
      this.keepaliveTimer = null;
    }
    await this.disconnect();
  }

  /**
   * Ping periodico: evita que las conexiones del pool ODBC queden ociosas y
   * se cuelguen (primera consulta tras inactividad = `Query timeout expired`).
   */
  private async pingLegacy(): Promise<void> {
    if (!this.isConnected || !this.pool) return;
    try {
      await this.runQuery((request) => request.query('SELECT 1 AS ok'));
    } catch (error: any) {
      this.logger.warn(`Ping legacy fallo (${error.message}); reconectando pool`);
      try {
        await this.reconnect();
      } catch (e: any) {
        this.logger.error(`No se pudo reconectar el pool legacy (${e.message})`);
      }
    }
  }

  async connect() {
    try {
      const { pool, mode } = await createLegacyPool(this.configService);
      this.pool = pool;

      await this.pool.connect();
      this.isConnected = true;
      const server = this.configService.get<string>('LEGACY_DB_SERVER', 'localhost');
      const database = this.configService.get<string>('LEGACY_DB_NAME', 'DBCIPCusco');
      const authLabel = mode === 'sql' ? 'Autenticacion SQL' : 'Autenticacion de Windows';
      this.logger.log(`Conectado exitosamente a SQL Server (${database} en ${server}) con ${authLabel}`);
    } catch (error: any) {
      this.logger.error(`Error conectando a SQL Server legacy (${error.message})`, error.stack);
      this.isConnected = false;
    }
  }

  async disconnect() {
    if (this.pool && this.isConnected) {
      await closePoolSafely(this.pool);
      this.isConnected = false;
      this.logger.log('Desconectado de SQL Server legacy');
    }
  }

  get databaseAvailable(): boolean {
    return this.isConnected && this.pool !== null;
  }

  /**
   * Garantiza un pool vivo antes de consultar. Si el pool cayo, lo recrea.
   */
  async ensureConnected(): Promise<boolean> {
    if (this.isConnected && this.pool) return true;
    try {
      await this.connect();
    } catch {
      // connect() ya loguea el error
    }
    return this.isConnected && this.pool !== null;
  }

  private async reconnect(): Promise<void> {
    const old = this.pool;
    this.pool = null;
    this.isConnected = false;
    await closePoolSafely(old);
    await this.connect();
  }

  /**
   * Ejecuta una consulta con un Request propio y reintento unico si el fallo
   * es reintentable (conexion colgada o timeout de consulta). LEGACY_DB es
   * solo lectura, por lo que reconectar y repetir la consulta es seguro.
   */
  async runQuery<T>(build: (request: sql.Request) => Promise<T>): Promise<T> {
    const execute = async (): Promise<T> => {
      if (!this.pool) {
        throw new Error('LEGACY_DB no disponible');
      }
      return build(this.pool.request());
    };

    return queryWithLegacyRetry(
      execute,
      () => this.reconnect(),
      (error) => this.logger.warn(`Conexion legacy perdida, reintentando (${error.message})`),
    );
  }

  /**
   * Ejecuta una sentencia de escritura controlada sobre LEGACY_DB SIN reintento
   * automático (a diferencia de runQuery para SELECT), evitando ejecuciones
   * duplicadas ante timeouts ambiguos. Uso exclusivo de actualizarDatosColegiado.
   */
  private async runWriteQuery<T>(build: (request: sql.Request) => Promise<T>): Promise<T> {
    if (!this.pool) {
      throw new Error('LEGACY_DB no disponible');
    }
    return build(this.pool.request());
  }

  private enforceReadOnly(query: string) {
    const writeRegex = /^\s*(INSERT|UPDATE|DELETE|TRUNCATE|DROP|ALTER|CREATE|MERGE|EXEC|EXECUTE)\b/i;
    if (writeRegex.test(query.trim())) {
      this.logger.error(`Intento de escritura bloqueado en LEGACY_DB: ${query.substring(0, 100)}`);
      throw new ForbiddenException('Operaciones de escritura estan estrictamente prohibidas en LEGACY_DB');
    }
  }

  async searchColegiados(params: {
    search?: string;
    page?: number;
    limit?: number;
    estado?: string;
  }) {
    const disponible = await this.ensureConnected();
    if (!disponible) {
      return { data: [], total: 0, page: params.page || 1, limit: params.limit || 25, totalPages: 0 };
    }

    const search = (params.search || '').trim();
    const page = Math.max(1, Number(params.page) || 1);
    const limit = Math.max(1, Math.min(100, Number(params.limit) || 25));
    const offset = (page - 1) * limit;

    let whereClause = '1=1';

    if (search) {
      whereClause += ` AND (
        c.cCodigoCIP = @searchExact OR
        c.cCodigoCIP LIKE @searchLike OR
        doc.cDocumentoIdentidad = @searchExact OR
        doc.cDocumentoIdentidad LIKE @searchLike OR
        p.cNombres LIKE @searchLike OR
        p.cApPaterno LIKE @searchLike OR
        p.cApMaterno LIKE @searchLike OR
        (p.cApPaterno + ' ' + COALESCE(p.cApMaterno, '') + ' ' + p.cNombres) LIKE @searchLike OR
        (p.cNombres + ' ' + p.cApPaterno + ' ' + COALESCE(p.cApMaterno, '')) LIKE @searchLike
      )`;
    }

    if (params.estado) {
      if (params.estado === 'HABILITADO') {
        whereClause += ' AND c.bHabilitado = 1';
      } else if (params.estado === 'NO HABILITADO') {
        whereClause += ' AND (c.bHabilitado = 0 OR c.bHabilitado IS NULL)';
      }
    }

    const countQuery = `
      SELECT COUNT(*) AS total
      FROM TColegiado c
      INNER JOIN TPersona p ON c.nIdPersona = p.nIdPersona
      LEFT JOIN (
        SELECT nIdPersona, MAX(cDocumentoIdentidad) AS cDocumentoIdentidad
        FROM TDocumentoPersona
        GROUP BY nIdPersona
      ) doc ON p.nIdPersona = doc.nIdPersona
      WHERE ${whereClause}
      OPTION (MAX_GRANT_PERCENT = 1)
    `;

    const dataQuery = `
      SELECT
        c.nIdColegiado AS COLEGIADO_ID,
        c.cCodigoCIP AS NUM_COLEGIATURA,
        c.cConsValorEstadoColegiado AS ESTADO_COLEGIADO_COD,
        COALESCE(estCol.cConsDescripcion, 'Normal') AS ESTADO_COLEGIADO,
        c.cConsValorTipoAsociado AS TIPO_ASOCIADO_COD,
        COALESCE(tipAsoc.cConsDescripcion, 'Ordinario') AS TIPO_ASOCIADO,
        COALESCE(doc.cDocumentoIdentidad, '') AS DNI,
        p.cNombres AS NOMBRES,
        p.cApPaterno AS APELLIDO_PATERNO,
        COALESCE(p.cApMaterno, '') AS APELLIDO_MATERNO,
        CASE WHEN c.bHabilitado = 1 THEN 'HABILITADO' ELSE 'NO HABILITADO' END AS ESTADO_COLEGIATURA,
        COALESCE(c.bHabilitado, 0) AS HABILITADO,
        c.dFechaUltimoPago AS FECHA_ULTIMO_PAGO,
        c.dFechaHabilitado AS FECHA_HABILITADO,
        COALESCE(cap.cNombreCap, '') AS ESPECIALIDAD,
        COALESCE(p.cNroCelular1, p.cTelefonoFijo, '') AS TELEFONO,
        COALESCE(p.cCorreoElectronico1, '') AS EMAIL,
        COALESCE(p.cDireccion, '') AS DIRECCION,
        cc.dFechaIncorporacionACIP AS FECHA_INGRESO,
        p.dFechaNacCreacion AS FECHA_NACIMIENTO,
        pn.cConsValorSexo AS SEXO
      FROM TColegiado c
      INNER JOIN TPersona p ON c.nIdPersona = p.nIdPersona
      LEFT JOIN (
        SELECT nIdPersona, MAX(cDocumentoIdentidad) AS cDocumentoIdentidad
        FROM TDocumentoPersona
        GROUP BY nIdPersona
      ) doc ON p.nIdPersona = doc.nIdPersona
      LEFT JOIN (
        SELECT nIdColegiado, MAX(nIdCapitulo) AS nIdCapitulo, MAX(dFechaIncorporacionACIP) AS dFechaIncorporacionACIP
        FROM TColegiadoCapitulo
        GROUP BY nIdColegiado
      ) cc ON c.nIdColegiado = cc.nIdColegiado
      LEFT JOIN TCapitulo cap ON cc.nIdCapitulo = cap.nIdCapitulo
      LEFT JOIN TPersonaNatural pn ON p.nIdPersona = pn.nIdPersona
      LEFT JOIN TConstante estCol ON estCol.nConsCod = 1103 AND (
        estCol.cConsValor = c.cConsValorEstadoColegiado
        OR LTRIM(RTRIM(estCol.cConsValor)) = LTRIM(RTRIM(c.cConsValorEstadoColegiado))
      )
      LEFT JOIN TConstante tipAsoc ON tipAsoc.nConsCod = 1101 AND (
        tipAsoc.cConsValor = c.cConsValorTipoAsociado
        OR LTRIM(RTRIM(tipAsoc.cConsValor)) = LTRIM(RTRIM(c.cConsValorTipoAsociado))
      )
      WHERE ${whereClause}
      ORDER BY 
        CASE WHEN c.cCodigoCIP IS NOT NULL AND c.cCodigoCIP <> '' THEN 0 ELSE 1 END,
        p.cApPaterno ASC, p.cNombres ASC
      OFFSET ${offset} ROWS FETCH NEXT ${limit} ROWS ONLY
      OPTION (MAX_GRANT_PERCENT = 1)
    `;

    this.enforceReadOnly(countQuery);
    this.enforceReadOnly(dataQuery);

    const bindSearch = (request: sql.Request) => {
      if (search) {
        request.input('searchExact', sql.VarChar(50), search);
        request.input('searchLike', sql.VarChar(200), `%${search}%`);
      }
      return request;
    };

    // Secuencial y con Request propio por consulta: el pool ODBC de Windows
    // no tolera bien consultas concurrentes y provoca cuelgues de ~90s.
    const countResult = await this.runQuery((request) =>
      bindSearch(request).query(countQuery),
    );
    const dataResult = await this.runQuery((request) =>
      bindSearch(request).query(dataQuery),
    );

    const total = Number(countResult.recordset[0]?.total || 0);

    return {
      data: dataResult.recordset,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async getCatalogosPadronColegiados() {
    const disponible = await this.ensureConnected();
    if (!disponible) {
      return {
        capitulos: [],
        estadosColegiado: [],
        tiposAsociado: [],
        sexos: [],
      };
    }

    const qCapitulos = `
      SELECT nIdCapitulo AS id, LTRIM(RTRIM(cNombreCap)) AS nombre
      FROM TCapitulo
      WHERE cNombreCap IS NOT NULL AND LTRIM(RTRIM(cNombreCap)) <> ''
      ORDER BY cNombreCap ASC
    `;
    const qEstados = `
      SELECT LTRIM(RTRIM(cConsValor)) AS codigo, LTRIM(RTRIM(cConsDescripcion)) AS nombre
      FROM TConstante
      WHERE nConsCod = 1103 AND LTRIM(RTRIM(cConsValor)) <> '1103'
      ORDER BY cConsValor ASC
    `;
    const qTipos = `
      SELECT LTRIM(RTRIM(cConsValor)) AS codigo, LTRIM(RTRIM(cConsDescripcion)) AS nombre
      FROM TConstante
      WHERE nConsCod = 1101 AND LTRIM(RTRIM(cConsValor)) <> '1101'
      ORDER BY cConsValor ASC
    `;
    const qSexos = `
      SELECT LTRIM(RTRIM(cConsValor)) AS codigo, LTRIM(RTRIM(cConsDescripcion)) AS nombre
      FROM TConstante
      WHERE nConsCod = 1020 AND LTRIM(RTRIM(cConsValor)) <> '1020'
      ORDER BY cConsValor ASC
    `;

    this.enforceReadOnly(qCapitulos);
    this.enforceReadOnly(qEstados);
    this.enforceReadOnly(qTipos);
    this.enforceReadOnly(qSexos);

    // Consultas secuenciales con Request propio por consulta (estabilidad ODBC Windows)
    const capRes = await this.runQuery((req) => req.query(qCapitulos));
    const estRes = await this.runQuery((req) => req.query(qEstados));
    const tipRes = await this.runQuery((req) => req.query(qTipos));
    const sexRes = await this.runQuery((req) => req.query(qSexos));

    return {
      capitulos: (capRes.recordset || []).map((r: any) => ({
        id: Number(r.id),
        nombre: String(r.nombre || '').trim(),
      })),
      estadosColegiado: (estRes.recordset || []).map((r: any) => ({
        codigo: String(r.codigo || '').trim(),
        nombre: String(r.nombre || '').trim(),
      })),
      tiposAsociado: (tipRes.recordset || []).map((r: any) => ({
        codigo: String(r.codigo || '').trim(),
        nombre: String(r.nombre || '').trim(),
      })),
      sexos: (sexRes.recordset || []).map((r: any) => ({
        codigo: String(r.codigo || '').trim(),
        nombre: String(r.nombre || '').trim(),
      })),
    };
  }

  async consultarPadronColegiados(
    filtros: {
      search?: string;
      capituloId?: number;
      habilitado?: 'TODOS' | 'HABILITADO' | 'NO_HABILITADO';
      estadoColegiado?: string;
      tipoAsociado?: string;
      sexo?: string;
      fechaIngresoDesde?: string;
      fechaIngresoHasta?: string;
      fechaUltimoPagoDesde?: string;
      fechaUltimoPagoHasta?: string;
      conCorreo?: 'TODOS' | 'SI' | 'NO';
      conCelular?: 'TODOS' | 'SI' | 'NO';
      sortBy?: string;
      sortDir?: 'asc' | 'desc';
      page?: number;
      limit?: number;
    },
    options?: {
      exportMode?: boolean;
      maxExportRows?: number;
    },
  ) {
    const disponible = await this.ensureConnected();
    const page = Math.max(1, Number(filtros.page) || 1);
    const limit = Math.max(1, Math.min(100, Number(filtros.limit) || 25));
    const emptyResumen = {
      total: 0,
      habilitados: 0,
      noHabilitados: 0,
      ordinarios: 0,
      vitalicios: 0,
      conCorreo: 0,
      conCelular: 0,
    };

    if (!disponible) {
      return {
        items: [],
        resumen: emptyResumen,
        pagination: { total: 0, page, limit, totalPages: 1 },
      };
    }

    const search = (filtros.search || '').trim();
    const capituloId =
      filtros.capituloId && Number.isInteger(Number(filtros.capituloId)) && Number(filtros.capituloId) > 0
        ? Number(filtros.capituloId)
        : null;
    const habilitado = filtros.habilitado || 'TODOS';
    const estadoColegiado =
      filtros.estadoColegiado && filtros.estadoColegiado !== 'TODOS'
        ? filtros.estadoColegiado.trim()
        : null;
    const tipoAsociado =
      filtros.tipoAsociado && filtros.tipoAsociado !== 'TODOS'
        ? filtros.tipoAsociado.trim()
        : null;
    const sexo = filtros.sexo && filtros.sexo !== 'TODOS' ? filtros.sexo.trim() : null;
    const fechaIngresoDesde = filtros.fechaIngresoDesde?.trim() || null;
    const fechaIngresoHasta = filtros.fechaIngresoHasta?.trim() || null;
    const fechaUltimoPagoDesde = filtros.fechaUltimoPagoDesde?.trim() || null;
    const fechaUltimoPagoHasta = filtros.fechaUltimoPagoHasta?.trim() || null;
    const conCorreo = filtros.conCorreo || 'TODOS';
    const conCelular = filtros.conCelular || 'TODOS';

    const whereParts: string[] = ['1 = 1'];

    if (search) {
      whereParts.push(`(
        c.cCodigoCIP = @searchExact OR
        c.cCodigoCIP LIKE @searchLike OR
        doc.cDocumentoIdentidad = @searchExact OR
        doc.cDocumentoIdentidad LIKE @searchLike OR
        p.cNombres LIKE @searchLike OR
        p.cApPaterno LIKE @searchLike OR
        p.cApMaterno LIKE @searchLike OR
        (p.cApPaterno + ' ' + COALESCE(p.cApMaterno, '') + ' ' + p.cNombres) LIKE @searchLike OR
        (p.cNombres + ' ' + p.cApPaterno + ' ' + COALESCE(p.cApMaterno, '')) LIKE @searchLike
      )`);
    }

    if (capituloId !== null) {
      whereParts.push('cc.nIdCapitulo = @capituloId');
    }

    if (habilitado === 'HABILITADO') {
      whereParts.push('c.bHabilitado = 1');
    } else if (habilitado === 'NO_HABILITADO') {
      whereParts.push('(c.bHabilitado = 0 OR c.bHabilitado IS NULL)');
    }

    if (estadoColegiado) {
      whereParts.push('LTRIM(RTRIM(ISNULL(c.cConsValorEstadoColegiado, \'\'))) = @estadoColegiado');
    }

    if (tipoAsociado) {
      whereParts.push('LTRIM(RTRIM(ISNULL(c.cConsValorTipoAsociado, \'\'))) = @tipoAsociado');
    }

    if (sexo) {
      whereParts.push('LTRIM(RTRIM(ISNULL(pn.cConsValorSexo, \'\'))) = @sexo');
    }

    if (fechaIngresoDesde) {
      whereParts.push('cc.dFechaIncorporacionACIP >= CAST(@fechaIngresoDesde AS DATE)');
    }
    if (fechaIngresoHasta) {
      whereParts.push('cc.dFechaIncorporacionACIP < DATEADD(DAY, 1, CAST(@fechaIngresoHasta AS DATE))');
    }

    if (fechaUltimoPagoDesde) {
      whereParts.push('c.dFechaUltimoPago >= CAST(@fechaUltimoPagoDesde AS DATE)');
    }
    if (fechaUltimoPagoHasta) {
      whereParts.push('c.dFechaUltimoPago < DATEADD(DAY, 1, CAST(@fechaUltimoPagoHasta AS DATE))');
    }

    if (conCorreo === 'SI') {
      whereParts.push("NULLIF(LTRIM(RTRIM(ISNULL(p.cCorreoElectronico1, ''))), '') IS NOT NULL");
    } else if (conCorreo === 'NO') {
      whereParts.push("NULLIF(LTRIM(RTRIM(ISNULL(p.cCorreoElectronico1, ''))), '') IS NULL");
    }

    if (conCelular === 'SI') {
      whereParts.push("NULLIF(LTRIM(RTRIM(COALESCE(p.cNroCelular1, p.cTelefonoFijo, ''))), '') IS NOT NULL");
    } else if (conCelular === 'NO') {
      whereParts.push("NULLIF(LTRIM(RTRIM(COALESCE(p.cNroCelular1, p.cTelefonoFijo, ''))), '') IS NULL");
    }

    const whereClause = whereParts.join(' AND ');

    const dir = filtros.sortDir === 'desc' ? 'DESC' : 'ASC';
    const orderByMap: Record<string, string> = {
      cip: `CASE WHEN c.cCodigoCIP IS NOT NULL AND c.cCodigoCIP <> '' THEN 0 ELSE 1 END, TRY_CAST(c.cCodigoCIP AS INT) ${dir}, c.cCodigoCIP ${dir}`,
      nombre: `p.cApPaterno ${dir}, p.cApMaterno ${dir}, p.cNombres ${dir}`,
      capitulo: `COALESCE(cap.cNombreCap, '') ${dir}, p.cApPaterno ASC, p.cNombres ASC`,
      fechaIngreso: `cc.dFechaIncorporacionACIP ${dir}, p.cApPaterno ASC`,
      fechaUltimoPago: `c.dFechaUltimoPago ${dir}, p.cApPaterno ASC`,
      habilitado: `COALESCE(c.bHabilitado, 0) ${dir}, p.cApPaterno ASC, p.cNombres ASC`,
    };
    const orderByClause = orderByMap[filtros.sortBy || 'nombre'] || orderByMap.nombre;

    const baseFrom = `
      FROM TColegiado c
      INNER JOIN TPersona p ON c.nIdPersona = p.nIdPersona
      LEFT JOIN (
        SELECT nIdPersona, MAX(cDocumentoIdentidad) AS cDocumentoIdentidad
        FROM TDocumentoPersona
        GROUP BY nIdPersona
      ) doc ON p.nIdPersona = doc.nIdPersona
      LEFT JOIN (
        SELECT nIdColegiado, MAX(nIdCapitulo) AS nIdCapitulo, MAX(dFechaIncorporacionACIP) AS dFechaIncorporacionACIP
        FROM TColegiadoCapitulo
        GROUP BY nIdColegiado
      ) cc ON c.nIdColegiado = cc.nIdColegiado
      LEFT JOIN TCapitulo cap ON cc.nIdCapitulo = cap.nIdCapitulo
      LEFT JOIN TPersonaNatural pn ON p.nIdPersona = pn.nIdPersona
    `;

    const summaryQuery = `
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN c.bHabilitado = 1 THEN 1 ELSE 0 END) AS habilitados,
        SUM(CASE WHEN c.bHabilitado = 0 OR c.bHabilitado IS NULL THEN 1 ELSE 0 END) AS noHabilitados,
        SUM(CASE WHEN LTRIM(RTRIM(ISNULL(c.cConsValorTipoAsociado, ''))) = '2' THEN 1 ELSE 0 END) AS vitalicios,
        SUM(CASE WHEN LTRIM(RTRIM(ISNULL(c.cConsValorTipoAsociado, ''))) <> '2' THEN 1 ELSE 0 END) AS ordinarios,
        SUM(CASE WHEN NULLIF(LTRIM(RTRIM(ISNULL(p.cCorreoElectronico1, ''))), '') IS NOT NULL THEN 1 ELSE 0 END) AS conCorreo,
        SUM(CASE WHEN NULLIF(LTRIM(RTRIM(COALESCE(p.cNroCelular1, p.cTelefonoFijo, ''))), '') IS NOT NULL THEN 1 ELSE 0 END) AS conCelular
      ${baseFrom}
      WHERE ${whereClause}
      OPTION (MAX_GRANT_PERCENT = 1)
    `;

    const offset = (page - 1) * limit;
    const exportMode = Boolean(options?.exportMode);
    const maxExportRows = Math.max(1, Math.min(25000, Number(options?.maxExportRows) || 25000));

    const selectCols = `
      SELECT ${exportMode ? `TOP (${maxExportRows})` : ''}
        c.nIdColegiado AS COLEGIADO_ID,
        LTRIM(RTRIM(COALESCE(c.cCodigoCIP, ''))) AS NUM_COLEGIATURA,
        LTRIM(RTRIM(COALESCE(doc.cDocumentoIdentidad, ''))) AS DNI,
        LTRIM(RTRIM(COALESCE(p.cNombres, ''))) AS NOMBRES,
        LTRIM(RTRIM(COALESCE(p.cApPaterno, ''))) AS APELLIDO_PATERNO,
        LTRIM(RTRIM(COALESCE(p.cApMaterno, ''))) AS APELLIDO_MATERNO,
        cc.nIdCapitulo AS CAPITULO_ID,
        LTRIM(RTRIM(COALESCE(cap.cNombreCap, ''))) AS ESPECIALIDAD,
        COALESCE(c.bHabilitado, 0) AS HABILITADO,
        CASE WHEN c.bHabilitado = 1 THEN 'HABILITADO' ELSE 'NO HABILITADO' END AS ESTADO_COLEGIATURA,
        LTRIM(RTRIM(COALESCE(c.cConsValorEstadoColegiado, ''))) AS ESTADO_COLEGIADO_COD,
        COALESCE(estCol.cConsDescripcion, 'Normal') AS ESTADO_COLEGIADO,
        LTRIM(RTRIM(COALESCE(c.cConsValorTipoAsociado, ''))) AS TIPO_ASOCIADO_COD,
        COALESCE(tipAsoc.cConsDescripcion, 'Ordinario') AS TIPO_ASOCIADO,
        LTRIM(RTRIM(COALESCE(pn.cConsValorSexo, ''))) AS SEXO_COD,
        COALESCE(sx.cConsDescripcion, '') AS SEXO,
        cc.dFechaIncorporacionACIP AS FECHA_INGRESO,
        c.dFechaUltimoPago AS FECHA_ULTIMO_PAGO,
        c.dFechaHabilitado AS FECHA_HABILITADO,
        p.dFechaNacCreacion AS FECHA_NACIMIENTO,
        LTRIM(RTRIM(COALESCE(p.cNroCelular1, p.cTelefonoFijo, ''))) AS TELEFONO,
        LTRIM(RTRIM(COALESCE(p.cCorreoElectronico1, ''))) AS EMAIL,
        LTRIM(RTRIM(COALESCE(p.cDireccion, ''))) AS DIRECCION
      ${baseFrom}
      LEFT JOIN TConstante estCol ON estCol.nConsCod = 1103 AND (
        estCol.cConsValor = c.cConsValorEstadoColegiado
        OR LTRIM(RTRIM(estCol.cConsValor)) = LTRIM(RTRIM(c.cConsValorEstadoColegiado))
      )
      LEFT JOIN TConstante tipAsoc ON tipAsoc.nConsCod = 1101 AND (
        tipAsoc.cConsValor = c.cConsValorTipoAsociado
        OR LTRIM(RTRIM(tipAsoc.cConsValor)) = LTRIM(RTRIM(c.cConsValorTipoAsociado))
      )
      LEFT JOIN TConstante sx ON sx.nConsCod = 1020 AND (
        sx.cConsValor = pn.cConsValorSexo
        OR LTRIM(RTRIM(sx.cConsValor)) = LTRIM(RTRIM(pn.cConsValorSexo))
      )
      WHERE ${whereClause}
      ORDER BY ${orderByClause}
      ${exportMode ? '' : `OFFSET ${offset} ROWS FETCH NEXT ${limit} ROWS ONLY`}
      OPTION (MAX_GRANT_PERCENT = 1)
    `;

    this.enforceReadOnly(summaryQuery);
    this.enforceReadOnly(selectCols);

    const bindFilters = (request: sql.Request) => {
      if (search) {
        request.input('searchExact', sql.VarChar(50), search);
        request.input('searchLike', sql.VarChar(200), `%${search}%`);
      }
      if (capituloId !== null) {
        request.input('capituloId', sql.Int, capituloId);
      }
      if (estadoColegiado) {
        request.input('estadoColegiado', sql.VarChar(20), estadoColegiado);
      }
      if (tipoAsociado) {
        request.input('tipoAsociado', sql.VarChar(20), tipoAsociado);
      }
      if (sexo) {
        request.input('sexo', sql.VarChar(20), sexo);
      }
      if (fechaIngresoDesde) {
        request.input('fechaIngresoDesde', sql.VarChar(10), fechaIngresoDesde);
      }
      if (fechaIngresoHasta) {
        request.input('fechaIngresoHasta', sql.VarChar(10), fechaIngresoHasta);
      }
      if (fechaUltimoPagoDesde) {
        request.input('fechaUltimoPagoDesde', sql.VarChar(10), fechaUltimoPagoDesde);
      }
      if (fechaUltimoPagoHasta) {
        request.input('fechaUltimoPagoHasta', sql.VarChar(10), fechaUltimoPagoHasta);
      }
      return request;
    };

    const summaryResult = await this.runQuery((req) => bindFilters(req).query(summaryQuery));
    const sumRow = summaryResult.recordset?.[0] || {};
    const total = Number(sumRow.total || 0);

    const resumen = {
      total,
      habilitados: Number(sumRow.habilitados || 0),
      noHabilitados: Number(sumRow.noHabilitados || 0),
      ordinarios: Number(sumRow.ordinarios || 0),
      vitalicios: Number(sumRow.vitalicios || 0),
      conCorreo: Number(sumRow.conCorreo || 0),
      conCelular: Number(sumRow.conCelular || 0),
    };

    const dataResult = await this.runQuery((req) => bindFilters(req).query(selectCols));

    return {
      items: dataResult.recordset || [],
      resumen,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async getColegiadoById(id: string | number) {
    if (!(await this.ensureConnected())) {
      throw new NotFoundException('Base de datos no disponible');
    }

    const query = `
      SELECT
        c.nIdColegiado AS COLEGIADO_ID,
        c.cCodigoCIP AS NUM_COLEGIATURA,
        c.cConsValorEstadoColegiado AS ESTADO_COLEGIADO_COD,
        COALESCE(estCol.cConsDescripcion, 'Normal') AS ESTADO_COLEGIADO,
        COALESCE(doc.cDocumentoIdentidad, '') AS DNI,
        doc.cConsValorTipoDocIdentidad AS TIPO_DOC_COD,
        c.cConsValorTipoAsociado AS TIPO_ASOCIADO_COD,
        p.cNombres AS NOMBRES,
        p.cApPaterno AS APELLIDO_PATERNO,
        COALESCE(p.cApMaterno, '') AS APELLIDO_MATERNO,
        CASE WHEN c.bHabilitado = 1 THEN 'HABILITADO' ELSE 'NO HABILITADO' END AS ESTADO_COLEGIATURA,
        COALESCE(c.bHabilitado, 0) AS HABILITADO,
        c.dFechaUltimoPago AS FECHA_ULTIMO_PAGO,
        c.dFechaHabilitado AS FECHA_HABILITADO,
        COALESCE(cap.cNombreCap, '') AS ESPECIALIDAD,
        COALESCE(p.cNroCelular1, p.cTelefonoFijo, '') AS TELEFONO,
        COALESCE(p.cCorreoElectronico1, '') AS EMAIL,
        COALESCE(p.cDireccion, '') AS DIRECCION,
        cc.dFechaIncorporacionACIP AS FECHA_INGRESO,
        p.dFechaNacCreacion AS FECHA_NACIMIENTO,
        pn.cConsValorSexo AS SEXO,
        pn.cConsValorEstadoCivil AS ESTADO_CIVIL_COD,
        COALESCE(ec.cConsdescripcion, '') AS ESTADO_CIVIL
      FROM TColegiado c
      INNER JOIN TPersona p ON c.nIdPersona = p.nIdPersona
      LEFT JOIN (
        SELECT nIdPersona, cDocumentoIdentidad, cConsValorTipoDocIdentidad,
          ROW_NUMBER() OVER (
            PARTITION BY nIdPersona
            ORDER BY 
              CASE 
                WHEN cConsValorTipoDocIdentidad = '1' THEN 1
                WHEN cConsValorTipoDocIdentidad = '4' THEN 2
                WHEN cConsValorTipoDocIdentidad = '7' THEN 3
                ELSE 9
              END,
              nIdDocumentoPersona DESC
          ) AS rn
        FROM TDocumentoPersona
        WHERE cConsValorTipoDocIdentidad IN ('1', '4', '7')
      ) doc ON p.nIdPersona = doc.nIdPersona AND doc.rn = 1
      LEFT JOIN (
        SELECT nIdColegiado, MAX(nIdCapitulo) AS nIdCapitulo, MAX(dFechaIncorporacionACIP) AS dFechaIncorporacionACIP
        FROM TColegiadoCapitulo
        GROUP BY nIdColegiado
      ) cc ON c.nIdColegiado = cc.nIdColegiado
      LEFT JOIN TCapitulo cap ON cc.nIdCapitulo = cap.nIdCapitulo
      LEFT JOIN TPersonaNatural pn ON p.nIdPersona = pn.nIdPersona
      LEFT JOIN TConstante ec ON ec.nConsCod = 1021 AND (
        ec.cConsValor = pn.cConsValorEstadoCivil
        OR LTRIM(RTRIM(ec.cConsValor)) = LTRIM(RTRIM(pn.cConsValorEstadoCivil))
        OR (
          TRY_CAST(pn.cConsValorEstadoCivil AS INT) IS NOT NULL 
          AND TRY_CAST(ec.cConsValor AS INT) = TRY_CAST(pn.cConsValorEstadoCivil AS INT)
        )
      )
      LEFT JOIN TConstante estCol ON estCol.nConsCod = 1103 AND (
        estCol.cConsValor = c.cConsValorEstadoColegiado
        OR LTRIM(RTRIM(estCol.cConsValor)) = LTRIM(RTRIM(c.cConsValorEstadoColegiado))
      )
      WHERE CAST(c.nIdColegiado AS VARCHAR) = @id OR c.cCodigoCIP = @id
    `;

    this.enforceReadOnly(query);
    const result = await this.runQuery((request) => {
      request.input('id', sql.VarChar, String(id).trim());
      return request.query(query);
    });
    const colegiado = result.recordset[0];
    if (!colegiado) {
      throw new NotFoundException(`Colegiado con ID ${id} no encontrado`);
    }

    return colegiado;
  }

  async getColegiadoByNumero(numeroColegiatura: string) {
    if (!(await this.ensureConnected())) {
      throw new NotFoundException('Base de datos no disponible');
    }

    const query = `
      SELECT
        c.nIdColegiado AS COLEGIADO_ID,
        c.cCodigoCIP AS NUM_COLEGIATURA,
        c.cConsValorEstadoColegiado AS ESTADO_COLEGIADO_COD,
        COALESCE(estCol.cConsDescripcion, 'Normal') AS ESTADO_COLEGIADO,
        COALESCE(doc.cDocumentoIdentidad, '') AS DNI,
        doc.cConsValorTipoDocIdentidad AS TIPO_DOC_COD,
        c.cConsValorTipoAsociado AS TIPO_ASOCIADO_COD,
        p.cNombres AS NOMBRES,
        p.cApPaterno AS APELLIDO_PATERNO,
        COALESCE(p.cApMaterno, '') AS APELLIDO_MATERNO,
        CASE WHEN c.bHabilitado = 1 THEN 'HABILITADO' ELSE 'NO HABILITADO' END AS ESTADO_COLEGIATURA,
        COALESCE(c.bHabilitado, 0) AS HABILITADO,
        c.dFechaUltimoPago AS FECHA_ULTIMO_PAGO,
        c.dFechaHabilitado AS FECHA_HABILITADO,
        COALESCE(cap.cNombreCap, '') AS ESPECIALIDAD,
        COALESCE(p.cNroCelular1, p.cTelefonoFijo, '') AS TELEFONO,
        COALESCE(p.cCorreoElectronico1, '') AS EMAIL,
        COALESCE(p.cDireccion, '') AS DIRECCION,
        COALESCE(p.cReferenciaDireccion, '') AS REFERENCIA,
        p.cCodUbigeoDepartamentoResidencia AS COD_DEPARTAMENTO,
        p.cCodUbigeoProvinciaResidencia AS COD_PROVINCIA,
        p.cCodUbigeoDistritoResidencia AS COD_DISTRITO,
        COALESCE(u.cDepartamento, '') AS DEPARTAMENTO,
        COALESCE(u.cProvincia, '') AS PROVINCIA,
        COALESCE(u.cDistrito, '') AS DISTRITO,
        pn.cConsValorEstadoCivil AS ESTADO_CIVIL_COD,
        COALESCE(ec.cConsdescripcion, '') AS ESTADO_CIVIL,
        cc.dFechaIncorporacionACIP AS FECHA_INGRESO,
        p.dFechaNacCreacion AS FECHA_NACIMIENTO,
        pn.cConsValorSexo AS SEXO
      FROM TColegiado c
      INNER JOIN TPersona p ON c.nIdPersona = p.nIdPersona
      LEFT JOIN (
        SELECT nIdPersona, cDocumentoIdentidad, cConsValorTipoDocIdentidad,
          ROW_NUMBER() OVER (
            PARTITION BY nIdPersona
            ORDER BY 
              CASE 
                WHEN cConsValorTipoDocIdentidad = '1' THEN 1
                WHEN cConsValorTipoDocIdentidad = '4' THEN 2
                WHEN cConsValorTipoDocIdentidad = '7' THEN 3
                ELSE 9
              END,
              nIdDocumentoPersona DESC
          ) AS rn
        FROM TDocumentoPersona
        WHERE cConsValorTipoDocIdentidad IN ('1', '4', '7')
      ) doc ON p.nIdPersona = doc.nIdPersona AND doc.rn = 1
      LEFT JOIN (
        SELECT nIdColegiado, MAX(nIdCapitulo) AS nIdCapitulo, MAX(dFechaIncorporacionACIP) AS dFechaIncorporacionACIP
        FROM TColegiadoCapitulo
        GROUP BY nIdColegiado
      ) cc ON c.nIdColegiado = cc.nIdColegiado
      LEFT JOIN TCapitulo cap ON cc.nIdCapitulo = cap.nIdCapitulo
      LEFT JOIN TPersonaNatural pn ON p.nIdPersona = pn.nIdPersona
      LEFT JOIN TUbigeo u ON 
        p.cCodUbigeoDepartamentoResidencia = u.cDepCod 
        AND p.cCodUbigeoProvinciaResidencia = u.cProcod 
        AND p.cCodUbigeoDistritoResidencia = u.cDiscod
      LEFT JOIN TConstante ec ON ec.nConsCod = 1021 AND (
        ec.cConsValor = pn.cConsValorEstadoCivil
        OR LTRIM(RTRIM(ec.cConsValor)) = LTRIM(RTRIM(pn.cConsValorEstadoCivil))
        OR (
          TRY_CAST(pn.cConsValorEstadoCivil AS INT) IS NOT NULL 
          AND TRY_CAST(ec.cConsValor AS INT) = TRY_CAST(pn.cConsValorEstadoCivil AS INT)
        )
      )
      LEFT JOIN TConstante estCol ON estCol.nConsCod = 1103 AND (
        estCol.cConsValor = c.cConsValorEstadoColegiado
        OR LTRIM(RTRIM(estCol.cConsValor)) = LTRIM(RTRIM(c.cConsValorEstadoColegiado))
      )
      WHERE (
        LTRIM(RTRIM(c.cCodigoCIP)) = @numero
        OR LTRIM(RTRIM(c.cCodigoCIP)) = @cipPadded
        OR LTRIM(RTRIM(c.cCodigoCIP)) = @cipNum
        OR (TRY_CAST(c.cCodigoCIP AS BIGINT) IS NOT NULL AND TRY_CAST(c.cCodigoCIP AS BIGINT) = TRY_CAST(@cipNum AS BIGINT))
      )
    `;

    const cipRaw = (numeroColegiatura || '').trim();
    const cipNum = cipRaw.replace(/^0+/, '') || cipRaw;
    const cipPadded = cipNum.padStart(6, '0');

    this.enforceReadOnly(query);
    const result = await this.runQuery((request) => {
      request.input('numero', sql.VarChar, cipRaw);
      request.input('cipPadded', sql.VarChar, cipPadded);
      request.input('cipNum', sql.VarChar, cipNum);
      return request.query(query);
    });
    const colegiado = result.recordset[0];
    if (!colegiado) {
      throw new NotFoundException(`Colegiado con N° Colegiatura ${numeroColegiatura} no encontrado`);
    }

    return colegiado;
  }

  async getColegiadoByCipAndDni(cip: string, dni: string) {
    if (!(await this.ensureConnected())) {
      throw new NotFoundException('Base de datos no disponible');
    }

    const cipRaw = (cip || '').trim();
    const dniRaw = (dni || '').trim().replace(/\s+/g, '');
    const cipNum = cipRaw.replace(/^0+/, '') || cipRaw;
    const cipPadded = cipNum.padStart(6, '0');
    const dniNum = dniRaw.replace(/^0+/, '') || dniRaw;
    const dniPadded8 = /^\d+$/.test(dniNum) ? dniNum.padStart(8, '0') : dniRaw;

    const query = `
      SELECT TOP 1
        c.nIdColegiado AS COLEGIADO_ID,
        c.cCodigoCIP AS NUM_COLEGIATURA,
        c.cConsValorEstadoColegiado AS ESTADO_COLEGIADO_COD,
        COALESCE(estCol.cConsDescripcion, 'Normal') AS ESTADO_COLEGIADO,
        COALESCE(doc.cDocumentoIdentidad, '') AS DNI,
        doc.cConsValorTipoDocIdentidad AS TIPO_DOC_COD,
        c.cConsValorTipoAsociado AS TIPO_ASOCIADO_COD,
        p.cNombres AS NOMBRES,
        p.cApPaterno AS APELLIDO_PATERNO,
        COALESCE(p.cApMaterno, '') AS APELLIDO_MATERNO,
        CASE WHEN c.bHabilitado = 1 THEN 'HABILITADO' ELSE 'NO HABILITADO' END AS ESTADO_COLEGIATURA,
        COALESCE(c.bHabilitado, 0) AS HABILITADO,
        c.dFechaUltimoPago AS FECHA_ULTIMO_PAGO,
        c.dFechaHabilitado AS FECHA_HABILITADO,
        COALESCE(cap.cNombreCap, '') AS ESPECIALIDAD,
        COALESCE(p.cNroCelular1, p.cTelefonoFijo, '') AS TELEFONO,
        COALESCE(p.cCorreoElectronico1, '') AS EMAIL,
        COALESCE(p.cDireccion, '') AS DIRECCION,
        COALESCE(p.cReferenciaDireccion, '') AS REFERENCIA,
        p.cCodUbigeoDepartamentoResidencia AS COD_DEPARTAMENTO,
        p.cCodUbigeoProvinciaResidencia AS COD_PROVINCIA,
        p.cCodUbigeoDistritoResidencia AS COD_DISTRITO,
        COALESCE(u.cDepartamento, '') AS DEPARTAMENTO,
        COALESCE(u.cProvincia, '') AS PROVINCIA,
        COALESCE(u.cDistrito, '') AS DISTRITO,
        pn.cConsValorEstadoCivil AS ESTADO_CIVIL_COD,
        COALESCE(ec.cConsdescripcion, '') AS ESTADO_CIVIL,
        cc.dFechaIncorporacionACIP AS FECHA_INGRESO,
        p.dFechaNacCreacion AS FECHA_NACIMIENTO,
        pn.cConsValorSexo AS SEXO
      FROM TColegiado c
      INNER JOIN TPersona p ON c.nIdPersona = p.nIdPersona
      LEFT JOIN (
        SELECT nIdPersona, cDocumentoIdentidad, cConsValorTipoDocIdentidad,
          ROW_NUMBER() OVER (
            PARTITION BY nIdPersona
            ORDER BY 
              CASE 
                WHEN LTRIM(RTRIM(cDocumentoIdentidad)) = @dni THEN 0
                WHEN LTRIM(RTRIM(cDocumentoIdentidad)) = @dniPadded8 THEN 0
                WHEN cConsValorTipoDocIdentidad = '1' THEN 1
                WHEN cConsValorTipoDocIdentidad = '4' THEN 2
                WHEN cConsValorTipoDocIdentidad = '7' THEN 3
                ELSE 9
              END,
              nIdDocumentoPersona DESC
          ) AS rn
        FROM TDocumentoPersona
        WHERE cConsValorTipoDocIdentidad IN ('1', '4', '6', '7')
      ) doc ON p.nIdPersona = doc.nIdPersona AND doc.rn = 1
      LEFT JOIN (
        SELECT nIdColegiado, MAX(nIdCapitulo) AS nIdCapitulo, MAX(dFechaIncorporacionACIP) AS dFechaIncorporacionACIP
        FROM TColegiadoCapitulo
        GROUP BY nIdColegiado
      ) cc ON c.nIdColegiado = cc.nIdColegiado
      LEFT JOIN TCapitulo cap ON cc.nIdCapitulo = cap.nIdCapitulo
      LEFT JOIN TPersonaNatural pn ON p.nIdPersona = pn.nIdPersona
      LEFT JOIN TUbigeo u ON 
        p.cCodUbigeoDepartamentoResidencia = u.cDepCod 
        AND p.cCodUbigeoProvinciaResidencia = u.cProcod 
        AND p.cCodUbigeoDistritoResidencia = u.cDiscod
      LEFT JOIN TConstante ec ON ec.nConsCod = 1021 AND (
        ec.cConsValor = pn.cConsValorEstadoCivil
        OR LTRIM(RTRIM(ec.cConsValor)) = LTRIM(RTRIM(pn.cConsValorEstadoCivil))
        OR (
          TRY_CAST(pn.cConsValorEstadoCivil AS INT) IS NOT NULL 
          AND TRY_CAST(ec.cConsValor AS INT) = TRY_CAST(pn.cConsValorEstadoCivil AS INT)
        )
      )
      LEFT JOIN TConstante estCol ON estCol.nConsCod = 1103 AND (
        estCol.cConsValor = c.cConsValorEstadoColegiado
        OR LTRIM(RTRIM(estCol.cConsValor)) = LTRIM(RTRIM(c.cConsValorEstadoColegiado))
      )
      WHERE (
        LTRIM(RTRIM(c.cCodigoCIP)) = @cip
        OR LTRIM(RTRIM(c.cCodigoCIP)) = @cipPadded
        OR LTRIM(RTRIM(c.cCodigoCIP)) = @cipNum
        OR (TRY_CAST(c.cCodigoCIP AS BIGINT) IS NOT NULL AND TRY_CAST(c.cCodigoCIP AS BIGINT) = TRY_CAST(@cipNum AS BIGINT))
      )
      AND (
        LTRIM(RTRIM(doc.cDocumentoIdentidad)) = @dni
        OR LTRIM(RTRIM(doc.cDocumentoIdentidad)) = @dniPadded8
        OR REPLACE(LTRIM(RTRIM(doc.cDocumentoIdentidad)), ' ', '') = @dni
        OR EXISTS (
          SELECT 1 FROM TDocumentoPersona dp
          WHERE dp.nIdPersona = p.nIdPersona
            AND (
              LTRIM(RTRIM(dp.cDocumentoIdentidad)) = @dni
              OR LTRIM(RTRIM(dp.cDocumentoIdentidad)) = @dniPadded8
              OR LTRIM(RTRIM(dp.cDocumentoIdentidad)) = @dniNum
              OR REPLACE(LTRIM(RTRIM(dp.cDocumentoIdentidad)), ' ', '') = @dni
              OR (
                TRY_CAST(dp.cDocumentoIdentidad AS BIGINT) IS NOT NULL 
                AND TRY_CAST(@dniNum AS BIGINT) IS NOT NULL 
                AND TRY_CAST(dp.cDocumentoIdentidad AS BIGINT) = TRY_CAST(@dniNum AS BIGINT)
              )
            )
        )
      )
    `;

    this.enforceReadOnly(query);
    const result = await this.runQuery((request) => {
      request.input('cip', sql.VarChar, cipRaw);
      request.input('cipPadded', sql.VarChar, cipPadded);
      request.input('cipNum', sql.VarChar, cipNum);
      request.input('dni', sql.VarChar, dniRaw);
      request.input('dniNum', sql.VarChar, dniNum);
      request.input('dniPadded8', sql.VarChar, dniPadded8);
      return request.query(query);
    });

    const colegiado = result.recordset[0];
    if (!colegiado) {
      throw new NotFoundException(`No se encontró ningún colegiado con CIP ${cipRaw} y documento ${dniRaw}`);
    }

    return colegiado;
  }

  /**
   * Busca hasta 2 colegiados cuyo correo electrónico registrado en TPersona.cCorreoElectronico1
   * coincida exactamente (case-insensitive y sin espacios laterales). Solo lectura (SELECT).
   * Retorna arreglo para permitir detectar colisiones (duplicados) de correo.
   */
  async getColegiadosByEmail(email: string): Promise<any[]> {
    if (!(await this.ensureConnected())) {
      throw new NotFoundException('Base de datos no disponible');
    }

    const emailNormalized = (email || '').trim().toLowerCase();
    if (!emailNormalized) return [];

    const query = `
      SELECT TOP 2
        c.nIdColegiado AS COLEGIADO_ID,
        c.cCodigoCIP AS NUM_COLEGIATURA,
        c.cConsValorEstadoColegiado AS ESTADO_COLEGIADO_COD,
        COALESCE(estCol.cConsDescripcion, 'Normal') AS ESTADO_COLEGIADO,
        COALESCE(doc.cDocumentoIdentidad, '') AS DNI,
        doc.cConsValorTipoDocIdentidad AS TIPO_DOC_COD,
        c.cConsValorTipoAsociado AS TIPO_ASOCIADO_COD,
        p.cNombres AS NOMBRES,
        p.cApPaterno AS APELLIDO_PATERNO,
        COALESCE(p.cApMaterno, '') AS APELLIDO_MATERNO,
        CASE WHEN c.bHabilitado = 1 THEN 'HABILITADO' ELSE 'NO HABILITADO' END AS ESTADO_COLEGIATURA,
        COALESCE(c.bHabilitado, 0) AS HABILITADO,
        c.dFechaUltimoPago AS FECHA_ULTIMO_PAGO,
        c.dFechaHabilitado AS FECHA_HABILITADO,
        COALESCE(cap.cNombreCap, '') AS ESPECIALIDAD,
        COALESCE(p.cNroCelular1, p.cTelefonoFijo, '') AS TELEFONO,
        COALESCE(p.cCorreoElectronico1, '') AS EMAIL,
        COALESCE(p.cDireccion, '') AS DIRECCION,
        COALESCE(p.cReferenciaDireccion, '') AS REFERENCIA,
        p.cCodUbigeoDepartamentoResidencia AS COD_DEPARTAMENTO,
        p.cCodUbigeoProvinciaResidencia AS COD_PROVINCIA,
        p.cCodUbigeoDistritoResidencia AS COD_DISTRITO,
        COALESCE(u.cDepartamento, '') AS DEPARTAMENTO,
        COALESCE(u.cProvincia, '') AS PROVINCIA,
        COALESCE(u.cDistrito, '') AS DISTRITO,
        pn.cConsValorEstadoCivil AS ESTADO_CIVIL_COD,
        COALESCE(ec.cConsdescripcion, '') AS ESTADO_CIVIL,
        cc.dFechaIncorporacionACIP AS FECHA_INGRESO,
        p.dFechaNacCreacion AS FECHA_NACIMIENTO,
        pn.cConsValorSexo AS SEXO
      FROM TColegiado c
      INNER JOIN TPersona p ON c.nIdPersona = p.nIdPersona
      LEFT JOIN (
        SELECT nIdPersona, cDocumentoIdentidad, cConsValorTipoDocIdentidad,
          ROW_NUMBER() OVER (
            PARTITION BY nIdPersona
            ORDER BY
              CASE
                WHEN cConsValorTipoDocIdentidad = '1' THEN 1
                WHEN cConsValorTipoDocIdentidad = '4' THEN 2
                WHEN cConsValorTipoDocIdentidad = '7' THEN 3
                ELSE 9
              END,
              nIdDocumentoPersona DESC
          ) AS rn
        FROM TDocumentoPersona
        WHERE cConsValorTipoDocIdentidad IN ('1', '4', '6', '7')
      ) doc ON p.nIdPersona = doc.nIdPersona AND doc.rn = 1
      LEFT JOIN (
        SELECT nIdColegiado, MAX(nIdCapitulo) AS nIdCapitulo, MAX(dFechaIncorporacionACIP) AS dFechaIncorporacionACIP
        FROM TColegiadoCapitulo
        GROUP BY nIdColegiado
      ) cc ON c.nIdColegiado = cc.nIdColegiado
      LEFT JOIN TCapitulo cap ON cc.nIdCapitulo = cap.nIdCapitulo
      LEFT JOIN TPersonaNatural pn ON p.nIdPersona = pn.nIdPersona
      LEFT JOIN TUbigeo u ON
        p.cCodUbigeoDepartamentoResidencia = u.cDepCod
        AND p.cCodUbigeoProvinciaResidencia = u.cProcod
        AND p.cCodUbigeoDistritoResidencia = u.cDiscod
      LEFT JOIN TConstante ec ON ec.nConsCod = 1021 AND (
        ec.cConsValor = pn.cConsValorEstadoCivil
        OR LTRIM(RTRIM(ec.cConsValor)) = LTRIM(RTRIM(pn.cConsValorEstadoCivil))
        OR (
          TRY_CAST(pn.cConsValorEstadoCivil AS INT) IS NOT NULL
          AND TRY_CAST(ec.cConsValor AS INT) = TRY_CAST(pn.cConsValorEstadoCivil AS INT)
        )
      )
      LEFT JOIN TConstante estCol ON estCol.nConsCod = 1103 AND (
        estCol.cConsValor = c.cConsValorEstadoColegiado
        OR LTRIM(RTRIM(estCol.cConsValor)) = LTRIM(RTRIM(c.cConsValorEstadoColegiado))
      )
      WHERE LOWER(LTRIM(RTRIM(p.cCorreoElectronico1))) = @email
    `;

    this.enforceReadOnly(query);
    const result = await this.runQuery((request) => {
      request.input('email', sql.VarChar(255), emailNormalized);
      return request.query(query);
    });

    return result.recordset || [];
  }

  async getTableColumns(tableName: string) {
    if (!this.pool || !this.isConnected) {
      return { error: 'DB no disponible' };
    }
    const allowedTables = ['TColegiadoHistorialPagos', 'TVenta', 'TVentaDetalle', 'TVentaItem', 'TVentaConcepto', 'TVentaDesglose', 'TCuotaConcepto', 'TCuotaMonto', 'TVentaCuota', 'TVentaDetalleConcepto', 'TColegiadoHistorialPagosDetalle', 'TColegiadoCuota'];
    if (!allowedTables.includes(tableName)) {
      return { error: `Tabla no permitida. Permitidas: ${allowedTables.join(', ')}` };
    }
    const request = this.pool.request();
    const result = await request.query(`
      SELECT TOP 1 *
      FROM [${tableName}]
    `);
    if (result.recordset.length === 0) {
      return { columns: [], rows: [], message: 'Tabla vacía' };
    }
    return {
      columns: Object.keys(result.recordset[0]),
      sampleRow: result.recordset[0],
      totalColumns: Object.keys(result.recordset[0]).length,
    };
  }

  async debugSearchColumns(keyword: string) {
    if (!this.pool || !this.isConnected) {
      return { error: 'DB no disponible' };
    }
    const request = this.pool.request();
    request.input('keyword', sql.VarChar, `%${keyword}%`);
    const result = await request.query(`
      SELECT
        t.name AS TableName,
        c.name AS ColumnName,
        ty.name AS DataType,
        c.max_length
      FROM sys.columns c
      INNER JOIN sys.tables t ON c.object_id = t.object_id
      INNER JOIN sys.types ty ON c.user_type_id = ty.user_type_id
      WHERE c.name LIKE @keyword
      ORDER BY t.name, c.name
    `);
    return result.recordset;
  }

  async getCuotasColegiado(colegiadoId: string | number) {
    if (!this.pool || !this.isConnected) {
      return [];
    }

    const request = this.pool.request();
    request.input('colegiadoId', sql.VarChar, String(colegiadoId).trim());

    const query = `
      SELECT
        hp.nId AS CUOTA_ID,
        hp.nIdColegiado AS COLEGIADO_ID,
        YEAR(COALESCE(v.dFechaVenta, hp.dFechaUltimoPago, hp.dFechaHabilitado)) AS ANIO,
        MONTH(COALESCE(v.dFechaVenta, hp.dFechaUltimoPago, hp.dFechaHabilitado)) AS MES,
        COALESCE(v.nTotalImporteVenta, 0) AS MONTO,
        CASE WHEN hp.bHabilitado = 1 THEN 'PAGADO' ELSE 'PENDIENTE' END AS ESTADO_PAGO,
        hp.dFechaHabilitado AS FECHA_VENCIMIENTO,
        v.dFechaVenta AS FECHA_PAGO,
        (COALESCE(v.cNroSerie, '') + '-' + COALESCE(v.cNroCorrelativo, '')) AS COMPROBANTE,
        hp.cObservacion AS OBSERVACIONES
      FROM TColegiadoHistorialPagos hp
      LEFT JOIN TVenta v ON hp.nIdVenta = v.nIdVenta
      WHERE CAST(hp.nIdColegiado AS VARCHAR) = @colegiadoId OR hp.cCodigoCIP = @colegiadoId
      ORDER BY hp.dFechaHabilitado DESC, hp.nId DESC
    `;

    this.enforceReadOnly(query);
    const result = await request.query(query);
    return result.recordset;
  }

  /**
   * Ejecuta una consulta SELECT arbitraria sobre LEGACY_DB.
   * Cada llamada crea su propio Request (nunca compartir Requests concurrentes).
   */
  async runReadOnlyQuery<T = any>(
    query: string,
    inputs: { name: string; type: any; value: any }[] = [],
  ): Promise<T[]> {
    this.enforceReadOnly(query);
    const disponible = await this.ensureConnected();
    if (!disponible) {
      return [];
    }
    const result = await this.runQuery((request) => {
      for (const input of inputs) {
        request.input(input.name, input.type, input.value);
      }
      return request.query(query);
    });
    return (result.recordset || []) as T[];
  }

  /**
   * Obtiene el catálogo completo de TUbigeo (departamento, provincia, distrito)
   */
  async getUbigeosCatalog() {
    if (!(await this.ensureConnected())) {
      return [];
    }
    const query = `
      SELECT 
        cDepCod AS depCod,
        cProcod AS proCod,
        cDiscod AS disCod,
        RTRIM(cDepartamento) AS departamento,
        RTRIM(cProvincia) AS provincia,
        RTRIM(cDistrito) AS distrito
      FROM TUbigeo
      ORDER BY cDepartamento, cProvincia, cDistrito
    `;
    this.enforceReadOnly(query);
    const res = await this.runQuery((req) => req.query(query));
    return res.recordset || [];
  }

  /**
   * Actualiza los datos de contacto y filiación del colegiado directamente
   * en las tablas maestras de DBCIPCusco (TPersona y TPersonaNatural).
   * EXCEPCIÓN CONTROLADA: Exclusivamente invocada por el módulo de Actualización de Datos.
   */
  async actualizarDatosColegiado(
    cip: string,
    datos: {
      email?: string;
      celular?: string;
      fechaNacimiento?: string | null;
      sexo?: string | null;
      direccion?: string | null;
      referencia?: string | null;
      departamento?: string | null;
      provincia?: string | null;
      distrito?: string | null;
      estadoCivil?: string | null;
    },
  ) {
    const disponible = await this.ensureConnected();
    if (!disponible) {
      throw new Error('Base de datos legado no disponible para actualizar');
    }

    const cipNormalized = String(cip).trim();
    const colegiadoResult = await this.runQuery((request) =>
      request
        .input('cip', sql.VarChar(50), cipNormalized)
        .input('cipPadded', sql.VarChar(50), cipNormalized.padStart(6, '0'))
        .query(`
          SELECT TOP 1 c.nIdColegiado, c.nIdPersona
          FROM TColegiado c
          WHERE c.cCodigoCIP = @cip OR c.cCodigoCIP = @cipPadded
        `),
    );

    const colegiado = colegiadoResult.recordset?.[0];
    if (!colegiado || !colegiado.nIdPersona) {
      throw new NotFoundException(`Colegiado con CIP ${cip} no encontrado en base de datos`);
    }

    const nIdPersona = Number(colegiado.nIdPersona);
    const updatedFields: string[] = [];

    // Normalizar sexo para TPersonaNatural ('1' = Masculino, '2' = Femenino)
    let sexoCodigo: string | null = null;
    if (datos.sexo) {
      const s = String(datos.sexo).toUpperCase().trim();
      if (s === '1' || s.startsWith('M')) sexoCodigo = '1';
      else if (s === '2' || s.startsWith('F')) sexoCodigo = '2';
    }

    // Normalizar estado civil para TPersonaNatural ('1'=Soltero, '2'=Casado, '3'=Viudo, '4'=Divorciado, '5'=Conviviente)
    let estadoCivilCodigo: string | null = null;
    if (datos.estadoCivil) {
      const ec = String(datos.estadoCivil).toUpperCase().trim();
      if (['1', '2', '3', '4', '5'].includes(ec)) estadoCivilCodigo = ec;
      else if (ec === '01' || ec === 'S' || ec.startsWith('SOL')) estadoCivilCodigo = '1';
      else if (ec === '02' || ec === 'C' || ec.startsWith('CAS')) estadoCivilCodigo = '2';
      else if (ec === '03' || ec === 'V' || ec.startsWith('VIU')) estadoCivilCodigo = '3';
      else if (ec === '04' || ec === 'D' || ec.startsWith('DIV')) estadoCivilCodigo = '4';
      else if (ec === '05' || ec.startsWith('CONV') || ec.includes('UNION')) estadoCivilCodigo = '5';
    }

    // Resolver códigos de ubigeo si se proporcionaron departamento y distrito
    let ubigeoCodigos: { depCod: string; proCod: string; disCod: string } | null = null;
    if (datos.departamento && datos.distrito) {
      try {
        const ubigeoRes = await this.runQuery((request) =>
          request
            .input('dep', sql.VarChar(60), datos.departamento!.trim())
            .input('prov', sql.VarChar(60), (datos.provincia || '').trim())
            .input('dist', sql.VarChar(60), datos.distrito!.trim())
            .query(`
              SELECT TOP 1 cDepCod AS depCod, cProcod AS proCod, cDiscod AS disCod
              FROM TUbigeo
              WHERE (cDepartamento = @dep OR cDepCod = @dep)
                AND (cProvincia = @prov OR cProcod = @prov OR @prov = '')
                AND (cDistrito = @dist OR cDiscod = @dist)
            `),
        );
        if (ubigeoRes.recordset?.[0]) {
          ubigeoCodigos = ubigeoRes.recordset[0];
        }
      } catch (err: any) {
        this.logger.warn(`No se pudo resolver códigos de ubigeo: ${err.message}`);
      }
    }

    // Actualizar TPersona (email, celular, fechaNacimiento, direccion, referencia, ubigeos)
    // Uso de runWriteQuery (sin retry automático ante timeout)
    await this.runWriteQuery(async (request) => {
      request.input('nIdPersona', sql.Int, nIdPersona);

      const setClauses: string[] = [];

      if (datos.email !== undefined && datos.email !== null && datos.email.trim() !== '') {
        request.input('email', sql.VarChar(100), datos.email.trim().slice(0, 100));
        setClauses.push('cCorreoElectronico1 = @email');
        updatedFields.push('cCorreoElectronico1');
      }

      if (datos.celular !== undefined && datos.celular !== null && datos.celular.trim() !== '') {
        // Regla confirmada para DBCIPCusco: para celulares peruanos (+51 / 519XXXXXXXX), guardar solo los 9 dígitos (9XXXXXXXX).
        // Para números internacionales de otros países, guardar hasta 15 dígitos.
        const rawCel = datos.celular.trim();
        let soloDigitos = rawCel.replace(/\D/g, '');
        if ((rawCel.startsWith('+51') || soloDigitos.startsWith('51')) && soloDigitos.length === 11 && soloDigitos.slice(2).startsWith('9')) {
          soloDigitos = soloDigitos.slice(2);
        }
        request.input('celular', sql.VarChar(15), soloDigitos.slice(0, 15));
        setClauses.push('cNroCelular1 = @celular');
        updatedFields.push('cNroCelular1');
      }

      if (datos.fechaNacimiento && datos.fechaNacimiento.trim() !== '') {
        try {
          const f = datos.fechaNacimiento.trim().slice(0, 10);
          const parsedDate = new Date(`${f}T00:00:00`);
          if (!isNaN(parsedDate.getTime())) {
            request.input('fechaNac', sql.DateTime, parsedDate);
            setClauses.push('dFechaNacCreacion = @fechaNac');
            updatedFields.push('dFechaNacCreacion');
          }
        } catch {}
      }

      if (datos.direccion !== undefined && datos.direccion !== null && datos.direccion.trim() !== '') {
        request.input('direccion', sql.VarChar(200), datos.direccion.trim().slice(0, 200));
        setClauses.push('cDireccion = @direccion');
        updatedFields.push('cDireccion');
      }

      if (datos.referencia !== undefined && datos.referencia !== null && datos.referencia.trim() !== '') {
        request.input('referencia', sql.VarChar(200), datos.referencia.trim().slice(0, 200));
        setClauses.push('cReferenciaDireccion = @referencia');
        updatedFields.push('cReferenciaDireccion');
      }

      if (ubigeoCodigos) {
        request.input('depCod', sql.VarChar(4), ubigeoCodigos.depCod);
        request.input('proCod', sql.VarChar(4), ubigeoCodigos.proCod);
        request.input('disCod', sql.VarChar(4), ubigeoCodigos.disCod);
        setClauses.push('cCodUbigeoDepartamentoResidencia = @depCod');
        setClauses.push('cCodUbigeoProvinciaResidencia = @proCod');
        setClauses.push('cCodUbigeoDistritoResidencia = @disCod');
        updatedFields.push('cCodUbigeoDepartamentoResidencia', 'cCodUbigeoProvinciaResidencia', 'cCodUbigeoDistritoResidencia');
      }

      if (setClauses.length > 0) {
        const updateSql = `
          UPDATE TPersona
          SET ${setClauses.join(', ')}
          WHERE nIdPersona = @nIdPersona
        `;
        await request.query(updateSql);
      }
    });

    // Actualizar TPersonaNatural (sexo, estado civil) sin retry automático
    if (sexoCodigo || estadoCivilCodigo) {
      await this.runWriteQuery((request) => {
        request.input('nIdPersona', sql.Int, nIdPersona);
        const setPnClauses: string[] = [];
        const insertCols: string[] = ['nIdPersona'];
        const insertVals: string[] = ['@nIdPersona'];

        if (sexoCodigo) {
          request.input('sexo', sql.VarChar(20), sexoCodigo);
          setPnClauses.push('cConsValorSexo = @sexo');
          insertCols.push('cConsValorSexo');
          insertVals.push('@sexo');
          updatedFields.push('cConsValorSexo');
        }

        if (estadoCivilCodigo) {
          request.input('estadoCivil', sql.VarChar(20), estadoCivilCodigo);
          setPnClauses.push('cConsValorEstadoCivil = @estadoCivil');
          insertCols.push('cConsValorEstadoCivil');
          insertVals.push('@estadoCivil');
          updatedFields.push('cConsValorEstadoCivil');
        }

        return request.query(`
          IF EXISTS (SELECT 1 FROM TPersonaNatural WHERE nIdPersona = @nIdPersona)
          BEGIN
            UPDATE TPersonaNatural
            SET ${setPnClauses.join(', ')}
            WHERE nIdPersona = @nIdPersona;
          END
          ELSE
          BEGIN
            INSERT INTO TPersonaNatural (${insertCols.join(', ')})
            VALUES (${insertVals.join(', ')});
          END
        `);
      });
    }

    this.logger.log(
      `[ACTUALIZACION DATOS] Actualizado en DBCIPCusco para nIdPersona ${nIdPersona} (CIP ${cip}): ${updatedFields.join(', ')}`,
    );

    return {
      nIdPersona,
      updatedFields,
    };
  }
}

