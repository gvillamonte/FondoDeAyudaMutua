import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { DistintivoService } from './distintivo.service';
import { DistintivoReporteService } from './distintivo-reporte.service';
import { ROLES_DISTINTIVO } from './distintivo.controller';

// PNG 1x1 válido en Base64 para pruebas reales de huella/firma y embebido en Excel/PDF
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

describe('DistintivoService & DistintivoReporteService', () => {
  let prismaMock: { $queryRaw: jest.Mock; $executeRaw: jest.Mock; $transaction: jest.Mock };
  let legacyMock: { runReadOnlyQuery: jest.Mock };
  let auditMock: { log: jest.Mock };
  let emailMock: { enviarConfirmacionEntrega: jest.Mock; enviarCodigoAutorizacionTercero: jest.Mock };
  let configMock: { get: jest.Mock };
  let service: DistintivoService;
  let reporteService: DistintivoReporteService;

  const campanaRow = {
    id: 1,
    codigo: 'DIST-2026',
    nombre: 'Distintivo Institucional CIP Cusco 2026',
    fecha_corte_ordinario: new Date('2026-11-01'),
    cuota_mensual_ref: 22.0,
  };

  const baseColegiado = {
    COLEGIADO_ID: 1234,
    NUM_COLEGIATURA: '412452',
    TIPO_ASOCIADO_COD: '1',
    TIPO_ASOCIADO_DESC: 'Ordinario',
    ESTADO_COLEGIADO_COD: '1',
    ESTADO_COLEGIADO: 'Normal',
    DNI: '45123456',
    NOMBRES: 'JUAN CARLOS',
    APELLIDO_PATERNO: 'QUISPE',
    APELLIDO_MATERNO: 'MAMANI',
    HABILITADO: 1,
    FECHA_ULTIMO_PAGO: new Date('2026-11-01'),
    FECHA_HABILITADO: new Date('2027-02-28'),
    OBSERVACION_PADRON: '',
    CAPITULO: 'INGENIERIA CIVIL',
    CELULAR: '984123456',
    EMAIL: 'jquispe@cipcusco.org.pe',
    DIRECCION: 'Av. El Sol 123',
    FECHA_INGRESO: new Date('2018-03-15'),
  };

  beforeEach(() => {
    prismaMock = {
      $queryRaw: jest.fn(),
      $executeRaw: jest.fn().mockResolvedValue(1),
      $transaction: jest.fn(),
    };
    legacyMock = { runReadOnlyQuery: jest.fn() };
    auditMock = { log: jest.fn().mockResolvedValue(null) };
    emailMock = {
      enviarConfirmacionEntrega: jest.fn().mockResolvedValue({
        sent: true,
        asunto: 'Confirmación de Entrega',
        error: null,
      }),
      enviarCodigoAutorizacionTercero: jest.fn().mockResolvedValue({
        sent: true,
        error: null,
      }),
    };
    configMock = {
      get: jest.fn((key: string) =>
        key === 'FRONTEND_PUBLIC_URL' ? 'https://cipcusco.org.pe' : undefined,
      ),
    };

    service = new DistintivoService(
      prismaMock as any,
      legacyMock as any,
      auditMock as any,
      emailMock as any,
      configMock as any,
    );
    reporteService = new DistintivoReporteService(service);
  });

  it('excluye explícitamente el rol DIRECTORIO de ROLES_DISTINTIVO', () => {
    expect(ROLES_DISTINTIVO).not.toContain('DIRECTORIO');
    expect(ROLES_DISTINTIVO).toContain('ADMINISTRADOR');
    expect(ROLES_DISTINTIVO).toContain('ALMACENERO');
    expect(ROLES_DISTINTIVO).toContain('MESA_PARTES');
    expect(ROLES_DISTINTIVO).toContain('CAJERO');
  });

  const mockCombosRegla = [
    {
      id: 2,
      codigo: 'COMBO-000001',
      nombre: 'DISTINTIVO 1',
      activo: 1,
      componentes_json: JSON.stringify([
        { nombre: 'MORRAL INSTITUCIONAL 2027', cantidad: 1 },
        { nombre: 'AGENDA INSTITUCIONAL 2027', cantidad: 1 },
        { nombre: 'CALENDARIO INSTITUCIONAL 2027', cantidad: 1 },
        { nombre: 'BECA DE 40HRS PARA ESPECIALIZACION IEPI', cantidad: 1 },
      ]),
    },
    {
      id: 3,
      codigo: 'COMBO-000002',
      nombre: 'DISTINTIVO 2',
      activo: 1,
      componentes_json: JSON.stringify([
        { nombre: 'MOCHILA INSTITUCIONAL', cantidad: 1 },
        { nombre: 'AGENDA INSTITUCIONAL 2027', cantidad: 1 },
        { nombre: 'CALENDARIO INSTITUCIONAL 2027', cantidad: 1 },
        { nombre: 'BECA DE 40HRS PARA ESPECIALIZACION IEPI', cantidad: 1 },
      ]),
    },
  ];

  it('aprueba colegiado ORDINARIO con dFechaUltimoPago >= 2026-11-01 y contacto completo', async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([campanaRow]) // campaña activa
      .mockResolvedValueOnce([]) // fallecido FAM
      .mockResolvedValueOnce([]) // entrega previa
      .mockResolvedValueOnce([]) // actualización contacto
      .mockResolvedValueOnce(mockCombosRegla) // combos regla incorporación
      .mockResolvedValueOnce([{ id: 10 }]); // insert validacion

    legacyMock.runReadOnlyQuery
      .mockResolvedValueOnce([{ nMonto: 22.0 }]) // tarifa A008
      .mockResolvedValueOnce([baseColegiado]) // buscar colegiado
      .mockResolvedValueOnce([]) // fraccionamiento
      .mockResolvedValueOnce([]); // transferencia

    const res = await service.buscarYValidarColegiado(
      { termino: '412452' },
      '11111111-1111-1111-1111-111111111111',
      '127.0.0.1',
      'jest',
    );

    expect(res.elegible).toBe(true);
    expect(res.estadoValidacion).toBe('ELEGIBLE');
    expect(res.colegiado.tipoAsociado).toBe('ORDINARIO');
    expect(res.comboAsignado?.codigo).toBe('COMBO-000001');
    expect(res.comboAsignado?.regla).toBe('COMBO_1_HASTA_2025');
    expect(res.montoAdeudado).toBe(0);
    expect(res.enlacePdfDeuda).toContain('/api/distintivo/deuda-pdf/10?token=');
    expect(res.whatsappRapido.url).toContain('https://wa.me/51984123456');
    expect(res.whatsappRapido.url).toContain('deuda-pdf');
  });

  it('bloquea ORDINARIO con dFechaUltimoPago < 2026-11-01, calcula monto adeudado y deriva a Caja', async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([campanaRow])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(mockCombosRegla)
      .mockResolvedValueOnce([{ id: 11 }]);

    legacyMock.runReadOnlyQuery
      .mockResolvedValueOnce([{ nMonto: 22.0 }])
      .mockResolvedValueOnce([
        { ...baseColegiado, FECHA_ULTIMO_PAGO: new Date('2026-08-01') }, // faltan 3 meses (sep, oct, nov)
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    const res = await service.buscarYValidarColegiado(
      { termino: '412452' },
      '11111111-1111-1111-1111-111111111111',
    );

    expect(res.elegible).toBe(false);
    expect(res.condicionDetectada).toBe('CON DEUDA');
    expect(res.mesesAdeudados).toBe(3);
    expect(res.montoAdeudado).toBe(66);
    expect(res.derivarACaja).toBe(true);
    expect(res.motivoBloqueo).toContain('Caja');
  });

  it('aprueba VITALICIO sin restricciones aunque no tenga pagos recientes', async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([campanaRow])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(mockCombosRegla)
      .mockResolvedValueOnce([{ id: 12 }]);

    legacyMock.runReadOnlyQuery
      .mockResolvedValueOnce([{ nMonto: 22.0 }])
      .mockResolvedValueOnce([
        {
          ...baseColegiado,
          TIPO_ASOCIADO_COD: '2',
          TIPO_ASOCIADO_DESC: 'Vitalicio',
          FECHA_ULTIMO_PAGO: null,
        },
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    const res = await service.buscarYValidarColegiado(
      { termino: '412452' },
      '11111111-1111-1111-1111-111111111111',
    );

    expect(res.elegible).toBe(true);
    expect(res.colegiado.tipoAsociado).toBe('VITALICIO');
    expect(res.montoAdeudado).toBe(0);
  });

  it('bloquea FALLECIDO, TRANSFERIDO y FRACCIONAMIENTO VIGENTE mostrando detalle completo', async () => {
    // 1) Fallecido
    prismaMock.$queryRaw
      .mockResolvedValueOnce([campanaRow])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(mockCombosRegla)
      .mockResolvedValueOnce([{ id: 13 }]);
    legacyMock.runReadOnlyQuery
      .mockResolvedValueOnce([{ nMonto: 22.0 }])
      .mockResolvedValueOnce([
        { ...baseColegiado, ESTADO_COLEGIADO_COD: '5', ESTADO_COLEGIADO: 'Fallecido' },
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    const resFal = await service.buscarYValidarColegiado({ termino: '412452' }, 'u1');
    expect(resFal.elegible).toBe(false);
    expect(resFal.condicionDetectada).toBe('FALLECIDO');
    expect(resFal.casosEspeciales.fallecido.activo).toBe(true);

    // 2) Transferido + Fraccionamiento vigente
    prismaMock.$queryRaw
      .mockResolvedValueOnce([campanaRow])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(mockCombosRegla)
      .mockResolvedValueOnce([{ id: 14 }]);
    legacyMock.runReadOnlyQuery
      .mockResolvedValueOnce([{ nMonto: 22.0 }])
      .mockResolvedValueOnce([
        { ...baseColegiado, ESTADO_COLEGIADO_COD: '3', ESTADO_COLEGIADO: 'Transferido' },
      ])
      .mockResolvedValueOnce([
        {
          nIdFraccionamiento: 9275,
          nNroCuotas: 6,
          nNroCuotasPagadas: 2,
          nDeudaAportes: 800,
          nDeudaMultas: 100,
          cMesInicialDeuda: '01-2024',
          dFechaFraccionamiento: new Date('2026-10-01'),
          cConsValorEstado: '0',
          ESTADO_DESC: 'VIGENTE',
          cObservacion: 'Convenio activo',
        },
      ])
      .mockResolvedValueOnce([
        {
          nIdTransferencia: 4464,
          DEPART_ORIGEN: 'CUSCO',
          DEPART_DESTINO: 'LIMA',
          cNroExpedienteSolicitudTransferencia: '0087-SCS-2026',
          dFechaSolicitudTransferencia: new Date('2026-11-20'),
          dFechaRegistroTransferencia: new Date('2026-11-26'),
          bHabilitado: 1,
        },
      ]);

    const resTr = await service.buscarYValidarColegiado({ termino: '412452' }, 'u1');
    expect(resTr.elegible).toBe(false);
    expect(resTr.casosEspeciales.transferido.activo).toBe(true);
    expect(resTr.casosEspeciales.transferido.expediente).toBe('0087-SCS-2026');
    expect(resTr.casosEspeciales.fraccionamiento.activo).toBe(true);
    expect(resTr.casosEspeciales.fraccionamiento.deudaAportes).toBe(800);
  });

  it('bloquea con YA_ENTREGADO mostrando mensaje y detalle completo de cuando recibió su distintivo', async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([campanaRow])
      .mockResolvedValueOnce([]) // fallecido FAM
      .mockResolvedValueOnce([
        {
          id: 77,
          codigo: 'ENT-2026-000077',
          fecha_entrega: new Date('2026-12-10T15:30:00Z'),
          numero_padron: '0042',
          entregado_por_nombre: 'MARIA LOPEZ',
          local_nombre: 'Sede Central Cusco',
          items_json: JSON.stringify([{ nombreItem: 'Medalla Institucional', codigoReferencia: 'MED-01' }]),
        },
      ]) // entregaPrevia
      .mockResolvedValueOnce([]) // actualización contacto
      .mockResolvedValueOnce(mockCombosRegla)
      .mockResolvedValueOnce([{ id: 15 }]); // insert validacion

    legacyMock.runReadOnlyQuery
      .mockResolvedValueOnce([{ nMonto: 22.0 }])
      .mockResolvedValueOnce([baseColegiado])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    const res = await service.buscarYValidarColegiado({ termino: '412452' }, 'u1');
    expect(res.elegible).toBe(false);
    expect(res.condicionDetectada).toBe('YA_ENTREGADO');
    expect(res.motivoBloqueo).toContain('El distintivo ya se entregó al colegiado');
    expect(res.casosEspeciales.entregaPrevia.existe).toBe(true);
    expect(res.casosEspeciales.entregaPrevia.codigo).toBe('ENT-2026-000077');
    expect(res.casosEspeciales.entregaPrevia.entregadoPorNombre).toBe('MARIA LOPEZ');
    expect(res.casosEspeciales.entregaPrevia.localNombre).toBe('Sede Central Cusco');
    expect(res.casosEspeciales.entregaPrevia.numeroPadron).toBe('0042');
    expect(res.casosEspeciales.entregaPrevia.itemsResumen).toBe('Medalla Institucional (MED-01)');

    const pdfEntregaPrevia = await reporteService.generarPdfDetalleDeuda({
      validacionId: 15,
      cip: '412452',
      dni: '45123456',
      nombreCompleto: 'JUAN CARLOS QUISPE MAMANI',
      capitulo: 'INGENIERIA CIVIL',
      tipoAsociado: 'ORDINARIO',
      estadoColegiado: 'Normal',
      elegible: false,
      estadoValidacion: 'BLOQUEADO',
      fechaIngreso: '2020-05-10',
      fechaUltimoPago: '2026-11-01',
      fechaCorteOrdinario: '2026-11-01',
      cuotaMensualRef: 22,
      mesesAdeudados: 0,
      montoAdeudado: 0,
      condicionDetectada: 'YA_ENTREGADO',
      motivoBloqueo: res.motivoBloqueo,
      campanaNombre: 'Campaña Distintivo 2026',
      entregaPrevia: res.casosEspeciales.entregaPrevia,
    });
    expect(pdfEntregaPrevia.slice(0, 5).toString('utf8')).toBe('%PDF-');
    expect(pdfEntregaPrevia.length).toBeGreaterThan(1000);
  });

  it('lanza NotFoundException cuando no existe el colegiado', async () => {
    prismaMock.$queryRaw.mockResolvedValueOnce([campanaRow]);
    legacyMock.runReadOnlyQuery
      .mockResolvedValueOnce([{ nMonto: 22.0 }])
      .mockResolvedValueOnce([]);

    await expect(service.buscarYValidarColegiado({ termino: '99999999' }, 'u1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('genera sesión de firma remota por WhatsApp solo si la validación es elegible', async () => {
    prismaMock.$queryRaw.mockResolvedValueOnce([{ id: 1, elegible: false }]);
    await expect(service.crearSesionFirmaRemota({ validacionId: 1 }, 'u1')).rejects.toBeInstanceOf(
      ConflictException,
    );

    prismaMock.$queryRaw
      .mockResolvedValueOnce([
        {
          id: 2,
          campana_id: 1,
          colegiado_id: '1234',
          dni: '45123456',
          cip: '412452',
          nombre_completo: 'JUAN CARLOS QUISPE MAMANI',
          celular_registrado: '984123456',
          elegible: true,
          estado_validacion: 'ELEGIBLE',
        },
      ])
      .mockResolvedValueOnce([{ id: 55, expires_at: new Date(Date.now() + 1_200_000) }]);

    const ses = await service.crearSesionFirmaRemota({ validacionId: 2 }, 'u1');
    expect(ses.firmaRemotaId).toBe(55);
    expect(ses.enlaceFirma).toContain('https://cipcusco.org.pe/firmar-distintivo/');
    expect(ses.whatsappUrl).toContain('https://wa.me/51984123456');
  });

  it('registra entrega en base de datos sin enviar correo automáticamente', async () => {
    emailMock.enviarConfirmacionEntrega.mockResolvedValueOnce({
      sent: false,
      asunto: 'Confirmación',
      error: 'SMTP timeout',
    });

    prismaMock.$queryRaw
      .mockResolvedValueOnce([
        {
          id: 10,
          campana_id: 1,
          colegiado_id: '1234',
          dni: '45123456',
          cip: '412452',
          nombre_completo: 'JUAN CARLOS QUISPE MAMANI',
          capitulo: 'INGENIERIA CIVIL',
          email_registrado: 'jquispe@cipcusco.org.pe',
          celular_registrado: '984123456',
          tipo_asociado: 'ORDINARIO',
          estado_validacion: 'ELEGIBLE',
          elegible: true,
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 55,
          validacion_id: 10,
          estado: 'FIRMADO',
          firma_base64: TINY_PNG_BASE64,
          firma_sha256: 'abc123',
        },
      ])
      .mockResolvedValueOnce([{ nombre_completo: 'Operador CIP' }])
      .mockResolvedValueOnce([]) // sin duplicado
      .mockResolvedValueOnce([]) // sin padron duplicado
      .mockResolvedValueOnce([
        { id: 2, codigo: 'PRD-000001', nombre: 'MORRAL', unidadBaseId: 1, unidadBaseAbreviatura: 'UND' },
        { id: 16, codigo: 'PRD-000009', nombre: 'Calendario 2027', unidadBaseId: 1, unidadBaseAbreviatura: 'UND' },
      ]) // productos catalogo
      .mockResolvedValueOnce([{ id: 1 }]) // almacen activo
      .mockResolvedValueOnce([{ id: 99 }]) // insert notif WA
      .mockResolvedValueOnce([
        {
          id: 77,
          codigo: 'DST-000001',
          campana_id: 1,
          validacion_id: 10,
          firma_remota_id: 55,
          colegiado_id: '1234',
          dni: '45123456',
          cip: '412452',
          nombre_completo: 'JUAN CARLOS QUISPE MAMANI',
          capitulo: 'INGENIERIA CIVIL',
          email_colegiado: 'jquispe@cipcusco.org.pe',
          celular_colegiado: '51984123456',
          condicion_colegiado: 'ORDINARIO',
          estado_validacion: 'ELEGIBLE',
          fecha_entrega: new Date('2026-12-10T11:30:00Z'),
          estado: 'ENTREGADO',
          observaciones: 'Entregado conforme',
          motivo_anulacion: null,
          entregado_por: 'u1',
          entregado_por_nombre: 'Operador CIP',
          huella_png_base64: TINY_PNG_BASE64,
          huella_sha256: 'h123',
          huella_calidad: 88,
          huella_nfiq: 1,
          huella_dispositivo: 'SecuGen Hamster Pro 20',
          huella_capturada_at: new Date('2026-12-10T11:29:00Z'),
          firma_base64: TINY_PNG_BASE64,
          firma_sha256: 'abc123',
          firmado_at: new Date('2026-12-10T11:28:00Z'),
          firmado_ip: '127.0.0.1',
          items_json: JSON.stringify([
            { tipoItem: 'MORRAL', nombreItem: 'Morral institucional CIP Cusco', entregado: true, cantidad: 1, codigoReferencia: null },
            { tipoItem: 'CALENDARIO', nombreItem: 'Calendario institucional CIP Cusco', entregado: true, cantidad: 1, codigoReferencia: null },
            { tipoItem: 'BECA_TARJETA_QR', nombreItem: 'Beca (Tarjeta física con QR)', entregado: true, cantidad: 1, codigoReferencia: 'BECA-2026-001' },
          ]),
          notificaciones_json: JSON.stringify([
            { id: 98, canal: 'EMAIL', estado: 'FALLIDO', intentos: 1, ultimoError: 'SMTP timeout' },
            { id: 99, canal: 'WHATSAPP', estado: 'PENDIENTE', intentos: 1, whatsappUrl: 'https://wa.me/51984123456?text=...' },
          ]),
        },
      ]);

    prismaMock.$transaction.mockImplementationOnce(async (fn: any) => {
      const tx = {
        $queryRaw: jest
          .fn()
          .mockResolvedValueOnce([{ nuevo_num: 1, prefijo: 'DST', longitud_correlativo: 6 }])
          .mockResolvedValueOnce([{ id: 77, codigo: 'DST-000001', fecha_entrega: new Date('2026-12-10T11:30:00Z') }]),
        $executeRaw: jest.fn().mockResolvedValue(1),
      };
      return fn(tx);
    });

    const entrega = await service.registrarEntrega(
      {
        numeroVale: 'V-0001',
        numeroPadron: '0001',
        validacionId: 10,
        firmaRemotaId: 55,
        huellaPngBase64: TINY_PNG_BASE64,
        huellaCalidad: 88,
        huellaNfiq: 1,
        huellaDispositivo: 'SecuGen Hamster Pro 20',
        almacenId: 1,
        descontarStock: false,
        productos: [
          { productoId: 2, cantidad: 1 },
          { productoId: 16, cantidad: 1, codigoReferencia: 'BECA-2026-001' },
        ],
        observaciones: 'Entregado conforme',
      },
      'u1',
    );

    expect(entrega.codigo).toBe('DST-000001');
    expect(entrega.estado).toBe('ENTREGADO');
    expect(entrega.notificacionEmail?.estado).toBe('PENDIENTE');
    expect(entrega.notificacionWhatsapp?.whatsappUrl).toContain('https://wa.me/51984123456');
  });

  it('rechaza huella con imagen inválida', async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([{ id: 10, campana_id: 1, colegiado_id: '1', elegible: true, email_registrado: 'a@b.pe', celular_registrado: '984111222' }])
      .mockResolvedValueOnce([{ id: 55, validacion_id: 10, estado: 'FIRMADO', firma_base64: TINY_PNG_BASE64 }])
      .mockResolvedValueOnce([{ nombre_completo: 'Op' }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 2, codigo: 'PRD-000001', nombre: 'MORRAL', unidadBaseId: 1, unidadBaseAbreviatura: 'UND' }]);

    await expect(
      service.registrarEntrega(
        {
          numeroVale: 'V-0002',
          numeroPadron: '0002',
          validacionId: 10,
          firmaRemotaId: 55,
          huellaPngBase64: Buffer.from('NOT_A_PNG_FILE_CONTENT_123456789012345678901234567890').toString('base64'),
          productos: [{ productoId: 2, cantidad: 1 }],
        },
        'u1',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('exporta reportes CSV, Excel (.xlsx) y PDF (%PDF-) con miniaturas PNG reales de huella y firma', async () => {
    const mockRow = {
      id: 77,
      codigo: 'DST-000001',
      colegiado_id: '1234',
      dni: '45123456',
      cip: '412452',
      nombre_completo: 'JUAN CARLOS QUISPE MAMANI',
      capitulo: 'INGENIERIA CIVIL',
      email_colegiado: 'jquispe@cipcusco.org.pe',
      celular_colegiado: '51984123456',
      condicion_colegiado: 'ORDINARIO',
      estado_validacion: 'ELEGIBLE',
      fecha_entrega: new Date('2026-12-10T11:30:00Z'),
      estado: 'ENTREGADO',
      observaciones: 'Conforme',
      motivo_anulacion: null,
      entregado_por: 'u1',
      entregado_por_nombre: 'Operador CIP',
      huella_png_base64: TINY_PNG_BASE64,
      huella_registrada: 1,
      huella_calidad: 90,
      huella_dispositivo: 'SecuGen Hamster Pro 20',
      firma_base64: TINY_PNG_BASE64,
      firma_registrada: 1,
      firmado_at: new Date('2026-12-10T11:28:00Z'),
      email_notif_id: 1,
      email_estado: 'ENVIADO',
      email_intentos: 1,
      email_enviado_at: new Date('2026-12-10T11:30:05Z'),
      email_error: null,
      wa_notif_id: 2,
      wa_estado: 'ENVIADO',
      wa_intentos: 1,
      wa_enviado_at: new Date('2026-12-10T11:31:00Z'),
      wa_url: 'https://wa.me/51984123456?text=ok',
      items_json: JSON.stringify([
        { tipoItem: 'MORRAL', nombreItem: 'Morral institucional CIP Cusco', entregado: true, cantidad: 1, codigoReferencia: null },
        { tipoItem: 'CALENDARIO', nombreItem: 'Calendario institucional CIP Cusco', entregado: true, cantidad: 1, codigoReferencia: null },
        { tipoItem: 'BECA_TARJETA_QR', nombreItem: 'Beca (Tarjeta física con QR)', entregado: true, cantidad: 1, codigoReferencia: 'BECA-2026-001' },
      ]),
      total_registros: 1,
      total_entregados: 1,
      total_anulados: 0,
      total_ordinarios: 1,
      total_vitalicios: 0,
      total_email_enviados: 1,
      total_wa_enviados: 1,
    };

    prismaMock.$queryRaw.mockResolvedValueOnce([mockRow]);
    const csv = await reporteService.exportarCsv({});
    expect(csv.toString('utf8')).toContain('DST-000001');
    expect(csv.toString('utf8')).toContain('BECA-2026-001');

    prismaMock.$queryRaw.mockResolvedValueOnce([mockRow]);
    const xlsx = await reporteService.exportarExcel({});
    expect(xlsx.slice(0, 2).toString('utf8')).toBe('PK');
    expect(xlsx.length).toBeGreaterThan(2000);

    prismaMock.$queryRaw.mockResolvedValueOnce([mockRow]);
    const pdf = await reporteService.exportarPdf({});
    expect(pdf.slice(0, 5).toString('utf8')).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(1000);

    const pdfValidacionElegible = await reporteService.generarPdfDetalleDeuda({
      validacionId: 10,
      cip: '412452',
      dni: '45123456',
      nombreCompleto: 'JUAN CARLOS QUISPE MAMANI',
      capitulo: 'INGENIERIA CIVIL',
      tipoAsociado: 'ORDINARIO',
      estadoColegiado: 'Normal',
      elegible: true,
      estadoValidacion: 'ELEGIBLE',
      fechaIngreso: '2020-05-10',
      fechaUltimoPago: '2026-11-01',
      fechaHabilitado: '2026-11-30',
      email: 'jquispe@cipcusco.org.pe',
      celular: '984123456',
      fechaCorteOrdinario: '2026-11-01',
      cuotaMensualRef: 22,
      mesesAdeudados: 0,
      montoAdeudado: 0,
      condicionDetectada: 'APROBADO',
      motivoBloqueo: null,
      campanaNombre: 'Campaña Distintivo 2026',
      comboAsignado: {
        id: 1,
        codigo: 'COMBO-000001',
        nombre: 'Kit Colegiado 2026',
        componentes: ['Medalla', 'Pin'],
      },
    });
    expect(pdfValidacionElegible.slice(0, 5).toString('utf8')).toBe('%PDF-');
    expect(pdfValidacionElegible.length).toBeGreaterThan(1000);
  });

  it('bloquea entrega de Combo con ConflictException cuando falta stock de algún componente (transacción atómica)', async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([
        {
          id: 10,
          campana_id: 1,
          colegiado_id: '1234',
          dni: '45123456',
          cip: '412452',
          nombre_completo: 'JUAN CARLOS QUISPE MAMANI',
          capitulo: 'INGENIERIA CIVIL',
          email_registrado: 'jquispe@cipcusco.org.pe',
          celular_registrado: '984123456',
          tipo_asociado: 'ORDINARIO',
          estado_validacion: 'ELEGIBLE',
          elegible: true,
        },
      ]) // validacion
      .mockResolvedValueOnce([
        {
          id: 55,
          validacion_id: 10,
          estado: 'FIRMADO',
          firma_base64: TINY_PNG_BASE64,
          firma_sha256: 'abc123',
        },
      ]) // firma
      .mockResolvedValueOnce([{ nombre_completo: 'Operador CIP' }]) // usuario
      .mockResolvedValueOnce([]) // sin entrega previa
      .mockResolvedValueOnce([]) // sin padron duplicado
      .mockResolvedValueOnce([{ id: 1, codigo: 'COMBO-000001', nombre: 'Combo 1', activo: true }]) // combo
      .mockResolvedValueOnce([
        {
          productoId: 2,
          cantidad: 1,
          codigo: 'PRD-000001',
          nombre: 'MORRAL',
          productoActivo: true,
          unidadBaseId: 1,
          unidadBaseAbreviatura: 'UND',
        },
        {
          productoId: 16,
          cantidad: 1,
          codigo: 'PRD-000009',
          nombre: 'Calendario 2027',
          productoActivo: true,
          unidadBaseId: 1,
          unidadBaseAbreviatura: 'UND',
        },
      ]) // componentes combo
      .mockResolvedValueOnce([{ id: 1 }]); // almacen activo

    const txExecuteMock = jest.fn();
    prismaMock.$transaction.mockImplementationOnce(async (fn: any) => {
      const tx = {
        $queryRaw: jest
          .fn()
          .mockResolvedValueOnce([{ stock_actual: 10 }]) // MORRAL sí tiene stock
          .mockResolvedValueOnce([{ stock_actual: 0 }]), // Calendario 2027 en 0 -> BLOQUEA
        $executeRaw: txExecuteMock,
      };
      return fn(tx);
    });

    await expect(
      service.registrarEntrega(
        {
          numeroVale: 'V-0003',
          numeroPadron: '0003',
          validacionId: 10,
          firmaRemotaId: 55,
          huellaPngBase64: TINY_PNG_BASE64,
          almacenId: 1,
          comboId: 1,
          comboCantidad: 1,
        },
        'u1',
      ),
    ).rejects.toThrow(/No se puede guardar: No hay stock suficiente.*"Calendario 2027".*Combo 1/);

    // Garantizar que NO se ejecutó ningún UPDATE de stock ni INSERT de entrega/item
    expect(txExecuteMock).not.toHaveBeenCalled();
  });

  it('descuenta stock individual de cada componente del Combo y registra Kardex SALIDA al confirmar entrega', async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([
        {
          id: 10,
          campana_id: 1,
          colegiado_id: '1234',
          dni: '45123456',
          cip: '412452',
          nombre_completo: 'JUAN CARLOS QUISPE MAMANI',
          capitulo: 'INGENIERIA CIVIL',
          email_registrado: 'jquispe@cipcusco.org.pe',
          celular_registrado: '984123456',
          tipo_asociado: 'ORDINARIO',
          estado_validacion: 'ELEGIBLE',
          elegible: true,
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 55,
          validacion_id: 10,
          estado: 'FIRMADO',
          firma_base64: TINY_PNG_BASE64,
          firma_sha256: 'abc123',
        },
      ])
      .mockResolvedValueOnce([{ nombre_completo: 'Operador CIP' }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 1, codigo: 'COMBO-000001', nombre: 'Combo 1', activo: true }])
      .mockResolvedValueOnce([
        {
          productoId: 2,
          cantidad: 1,
          codigo: 'PRD-000001',
          nombre: 'MORRAL',
          productoActivo: true,
          unidadBaseId: 1,
          unidadBaseAbreviatura: 'UND',
        },
        {
          productoId: 16,
          cantidad: 1,
          codigo: 'PRD-000009',
          nombre: 'Calendario 2027',
          productoActivo: true,
          unidadBaseId: 1,
          unidadBaseAbreviatura: 'UND',
        },
      ])
      .mockResolvedValueOnce([{ id: 1 }])
      .mockResolvedValueOnce([{ id: 101 }]) // notif WA
      .mockResolvedValueOnce([
        {
          id: 88,
          codigo: 'DST-000002',
          campana_id: 1,
          validacion_id: 10,
          firma_remota_id: 55,
          colegiado_id: '1234',
          dni: '45123456',
          cip: '412452',
          nombre_completo: 'JUAN CARLOS QUISPE MAMANI',
          capitulo: 'INGENIERIA CIVIL',
          email_colegiado: 'jquispe@cipcusco.org.pe',
          celular_colegiado: '51984123456',
          condicion_colegiado: 'ORDINARIO',
          estado_validacion: 'ELEGIBLE',
          fecha_entrega: new Date('2026-12-10T12:00:00Z'),
          estado: 'ENTREGADO',
          observaciones: null,
          motivo_anulacion: null,
          entregado_por: 'u1',
          entregado_por_nombre: 'Operador CIP',
          huella_png_base64: TINY_PNG_BASE64,
          huella_sha256: 'h123',
          huella_calidad: 90,
          huella_nfiq: 1,
          huella_dispositivo: 'SecuGen',
          huella_capturada_at: new Date('2026-12-10T12:00:00Z'),
          firma_base64: TINY_PNG_BASE64,
          firma_sha256: 'abc123',
          firmado_at: new Date('2026-12-10T11:59:00Z'),
          firmado_ip: '127.0.0.1',
          items_json: JSON.stringify([
            { tipoItem: 'PRODUCTO_ALMACEN', nombreItem: 'MORRAL', entregado: true, cantidad: 1, codigoReferencia: null },
            { tipoItem: 'PRODUCTO_ALMACEN', nombreItem: 'Calendario 2027', entregado: true, cantidad: 1, codigoReferencia: 'CAL-001' },
          ]),
          notificaciones_json: JSON.stringify([
            { id: 100, canal: 'EMAIL', estado: 'ENVIADO', intentos: 1, ultimoError: null },
            { id: 101, canal: 'WHATSAPP', estado: 'PENDIENTE', intentos: 1, whatsappUrl: 'https://wa.me/51984123456?text=ok' },
          ]),
        },
      ]);

    const txQueryMock = jest
      .fn()
      .mockResolvedValueOnce([{ stock_actual: 5 }]) // stock MORRAL
      .mockResolvedValueOnce([{ stock_actual: 3 }]) // stock Calendario 2027
      .mockResolvedValueOnce([{ nuevo_num: 2, prefijo: 'DST', longitud_correlativo: 6 }]) // seq
      .mockResolvedValueOnce([{ id: 88, codigo: 'DST-000002', fecha_entrega: new Date('2026-12-10T12:00:00Z') }]) // insert entrega
      .mockResolvedValueOnce([{ id: 501 }]) // mov salida MORRAL
      .mockResolvedValueOnce([{ id: 502 }]); // mov salida Calendario 2027
    const txExecuteMock = jest.fn().mockResolvedValue(1);

    prismaMock.$transaction.mockImplementationOnce(async (fn: any) =>
      fn({ $queryRaw: txQueryMock, $executeRaw: txExecuteMock }),
    );

    const res = await service.registrarEntrega(
      {
        numeroVale: 'V-0004',
        numeroPadron: '0004',
        validacionId: 10,
        firmaRemotaId: 55,
        huellaPngBase64: TINY_PNG_BASE64,
        almacenId: 1,
        comboId: 1,
        comboCantidad: 1,
        comboCodigosReferencia: { '16': 'CAL-001' },
      },
      'u1',
    );

    expect(res.codigo).toBe('DST-000002');
    expect(res.estado).toBe('ENTREGADO');
    // 1 update secuencia + 2 updates de stock individual + 2 inserts de entrega_items = 5 executeRaw
    expect(txExecuteMock).toHaveBeenCalledTimes(5);
    expect(auditMock.log).toHaveBeenCalledWith(
      expect.objectContaining({
        entity: 'distintivo_entrega',
        changes: expect.objectContaining({
          subAction: 'REGISTRAR_ENTREGA_COMBO_DISTINTIVO',
          combo: expect.objectContaining({ codigo: 'COMBO-000001', nombre: 'Combo 1' }),
        }),
      }),
    );
  });

  it('bloquea con ForbiddenException cuando un operador con sede asignada intenta entregar en otra sede', async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([
        {
          id: 10,
          campana_id: 1,
          colegiado_id: '1234',
          dni: '45123456',
          cip: '412452',
          nombre_completo: 'JUAN CARLOS QUISPE MAMANI',
          capitulo: 'INGENIERIA CIVIL',
          email_registrado: 'jquispe@cipcusco.org.pe',
          celular_registrado: '984123456',
          tipo_asociado: 'ORDINARIO',
          estado_validacion: 'ELEGIBLE',
          elegible: true,
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 55,
          validacion_id: 10,
          estado: 'FIRMADO',
          firma_base64: TINY_PNG_BASE64,
          firma_sha256: 'abc123',
        },
      ])
      .mockResolvedValueOnce([
        {
          nombre_completo: 'Operador Sicuani',
          rol: 'OPERADOR_FAM',
          local_id: 2,
          local_nombre: 'OFICINA DE ENLACE CANCHIS-SICUANI',
        },
      ])
      .mockResolvedValueOnce([]) // sin duplicado
      .mockResolvedValueOnce([]) // sin padron duplicado
      .mockResolvedValueOnce([
        { id: 2, codigo: 'PRD-000001', nombre: 'MORRAL', usaStock: true, unidadBaseId: 1, unidadBaseAbreviatura: 'UND' },
      ]);

    await expect(
      service.registrarEntrega(
        {
          numeroVale: 'V-0005',
          numeroPadron: '0005',
          validacionId: 10,
          firmaRemotaId: 55,
          huellaPngBase64: TINY_PNG_BASE64,
          localId: 1, // intenta entregar en SEDE PRINCIPAL siendo de SICUANI
          productos: [{ productoId: 2, cantidad: 1 }],
        },
        'u-sicuani',
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('asigna automáticamente COMBO-000002 (con Mochila) a incorporados entre enero y noviembre 2026', async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([campanaRow])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(mockCombosRegla)
      .mockResolvedValueOnce([{ id: 21 }]);

    legacyMock.runReadOnlyQuery
      .mockResolvedValueOnce([{ nMonto: 22.0 }])
      .mockResolvedValueOnce([
        { ...baseColegiado, FECHA_INGRESO: new Date('2026-06-15') },
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    const res = await service.buscarYValidarColegiado({ termino: '412452' }, 'u1');
    expect(res.elegible).toBe(true);
    expect(res.comboAsignado?.codigo).toBe('COMBO-000002');
    expect(res.comboAsignado?.nombre).toBe('DISTINTIVO 2');
    expect(res.comboAsignado?.regla).toBe('COMBO_2_2026_ENE_NOV');
    expect(res.comboAsignado?.componentes).toContain('MOCHILA INSTITUCIONAL');
  });

  it('bloquea colegiados incorporados desde 01/12/2026 o sin fecha de incorporación registrada', async () => {
    // Caso 1: incorporado en diciembre 2026
    prismaMock.$queryRaw
      .mockResolvedValueOnce([campanaRow])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(mockCombosRegla)
      .mockResolvedValueOnce([{ id: 22 }]);

    legacyMock.runReadOnlyQuery
      .mockResolvedValueOnce([{ nMonto: 22.0 }])
      .mockResolvedValueOnce([
        { ...baseColegiado, FECHA_INGRESO: new Date('2026-12-05') },
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    const resDic = await service.buscarYValidarColegiado({ termino: '412452' }, 'u1');
    expect(resDic.elegible).toBe(false);
    expect(resDic.condicionDetectada).toBe('FUERA_RANGO_INCORPORACION');
    expect(resDic.comboAsignado).toBeNull();

    // Caso 2: sin fecha de incorporación
    prismaMock.$queryRaw
      .mockResolvedValueOnce([campanaRow])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(mockCombosRegla)
      .mockResolvedValueOnce([{ id: 23 }]);

    legacyMock.runReadOnlyQuery
      .mockResolvedValueOnce([{ nMonto: 22.0 }])
      .mockResolvedValueOnce([
        { ...baseColegiado, FECHA_INGRESO: null },
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    const resSinFecha = await service.buscarYValidarColegiado({ termino: '412452' }, 'u1');
    expect(resSinFecha.elegible).toBe(false);
    expect(resSinFecha.condicionDetectada).toBe('SIN_FECHA_INCORPORACION');
    expect(resSinFecha.comboAsignado).toBeNull();
  });

  it('bloquea con ConflictException en registrarEntrega si se intenta entregar otro combo distinto al asignado', async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([
        {
          id: 21,
          campana_id: 1,
          colegiado_id: '1234',
          dni: '45123456',
          cip: '412452',
          nombre_completo: 'JUAN CARLOS QUISPE MAMANI',
          capitulo: 'INGENIERIA CIVIL',
          email_registrado: 'jquispe@cipcusco.org.pe',
          celular_registrado: '984123456',
          tipo_asociado: 'ORDINARIO',
          estado_validacion: 'ELEGIBLE',
          elegible: true,
          detalle_validacion_json: JSON.stringify({
            comboAsignado: {
              id: 3,
              codigo: 'COMBO-000002',
              nombre: 'DISTINTIVO 2',
              regla: 'COMBO_2_2026_ENE_NOV',
              fechaIncorporacion: '2026-06-15',
            },
          }),
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 55,
          validacion_id: 21,
          estado: 'FIRMADO',
          firma_base64: TINY_PNG_BASE64,
          firma_sha256: 'abc123',
        },
      ])
      .mockResolvedValueOnce([{ nombre_completo: 'Admin CIP', rol: 'ADMINISTRADOR', local_id: null }]);

    await expect(
      service.registrarEntrega(
        {
          numeroVale: 'V-0006',
          numeroPadron: '0006',
          validacionId: 21,
          firmaRemotaId: 55,
          huellaPngBase64: TINY_PNG_BASE64,
          almacenId: 1,
          comboId: 2, // intenta entregar Combo 1 cuando le corresponde Combo 2 (id 3)
          comboCantidad: 1,
        },
        'u1',
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rechaza con ConflictException si el numeroPadron ya fue registrado en otra entrega', async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([
        {
          id: 10,
          campana_id: 1,
          colegiado_id: '1234',
          dni: '45123456',
          cip: '412452',
          nombre_completo: 'JUAN CARLOS QUISPE MAMANI',
          capitulo: 'INGENIERIA CIVIL',
          email_registrado: 'jquispe@cipcusco.org.pe',
          celular_registrado: '984123456',
          tipo_asociado: 'VITALICIO',
          estado_validacion: 'ELEGIBLE',
          elegible: true,
        },
      ])
      .mockResolvedValueOnce([{ nombre_completo: 'Admin CIP', rol: 'ADMINISTRADOR', local_id: null }])
      .mockResolvedValueOnce([]) // sin duplicado de colegiado
      .mockResolvedValueOnce([]) // sin duplicado de vale
      .mockResolvedValueOnce([{ codigo: 'DST-000001', cip: '999999', nombre_completo: 'OTRO COLEGIADO' }]);

    await expect(
      service.registrarEntrega(
        {
          numeroVale: 'V-9999',
          numeroPadron: '9999',
          validacionId: 10,
          huellaPngBase64: TINY_PNG_BASE64,
          productos: [{ productoId: 2, cantidad: 1 }],
        },
        'u1',
      ),
    ).rejects.toThrow(/El N° de Padrón "9999" ya fue registrado/);
  });

  it('rechaza con BadRequestException si el numeroPadron contiene letras', async () => {
    await expect(
      service.registrarEntrega(
        {
          numeroVale: 'V-1069',
          numeroPadron: 'ABC123',
          validacionId: 10,
          huellaPngBase64: TINY_PNG_BASE64,
          productos: [{ productoId: 2, cantidad: 1 }],
        },
        'u1',
      ),
    ).rejects.toThrow(/solo debe contener números/);
  });

  it('genera código OTP y código de verificación TER-XXXXXX para entrega a tercero con Carta Poder', async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([
        {
          id: 10,
          campana_id: 1,
          colegiado_id: '1234',
          dni: '45123456',
          cip: '412452',
          nombre_completo: 'JUAN CARLOS QUISPE MAMANI',
          email_registrado: 'jquispe@cipcusco.org.pe',
          celular_registrado: '984123456',
          elegible: true,
        },
      ])
      .mockResolvedValueOnce([{ id: 88 }]);

    const res = await service.solicitarAutorizacionTercero(
      {
        validacionId: 10,
        terceroDni: '70123456',
        terceroNombreCompleto: 'MARIA LOPEZ QUISPE',
        terceroParentesco: 'Cónyuge',
        canalEnvio: 'AMBOS',
      },
      'u1',
    );

    expect(res.autorizacionId).toBe(88);
    expect(res.codigoVerificacion).toMatch(/^TER-[A-F0-9]{6}$/);
    expect(res.urlVerificacion).toContain(`/verificar-distintivo/${res.codigoVerificacion}`);
    expect(res.whatsappUrl).toContain('https://wa.me/51984123456');
  });

  it('rechaza entrega a tercero si falta alguno de los 3 documentos obligatorios (Carta Poder / DNIs)', async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([
        {
          id: 10,
          campana_id: 1,
          colegiado_id: '1234',
          dni: '45123456',
          cip: '412452',
          nombre_completo: 'JUAN CARLOS QUISPE MAMANI',
          capitulo: 'INGENIERIA CIVIL',
          email_registrado: 'jquispe@cipcusco.org.pe',
          celular_registrado: '984123456',
          tipo_asociado: 'ORDINARIO',
          estado_validacion: 'ELEGIBLE',
          elegible: true,
        },
      ])
      .mockResolvedValueOnce([{ nombre_completo: 'Admin CIP', rol: 'ADMINISTRADOR', local_id: null }])
      .mockResolvedValueOnce([]) // dup entrega
      .mockResolvedValueOnce([]) // dup padron
      .mockResolvedValueOnce([
        {
          id: 2,
          codigo: 'PRD-002',
          nombre: 'PIN CIP',
          activo: true,
          usa_stock: false,
          unidad_base_id: 1,
          unidad_abrev: 'UND',
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 88,
          validacion_id: 10,
          estado: 'VERIFICADO',
          expires_at: new Date(Date.now() + 600_000),
          codigo_verificacion: 'TER-ABC123',
          tercero_dni: '70123456',
          tercero_nombre_completo: 'MARIA LOPEZ QUISPE',
        },
      ]);

    await expect(
      service.registrarEntrega(
        {
          numeroVale: 'V-0099',
          numeroPadron: '0099',
          validacionId: 10,
          tipoEntrega: 'TERCERO',
          autorizacionTerceroId: 88,
          cartaPoderBase64: `data:image/png;base64,${TINY_PNG_BASE64}`,
          dniColegiadoBase64: `data:image/png;base64,${TINY_PNG_BASE64}`,
          // falta dniTerceroBase64
          productos: [{ productoId: 2, cantidad: 1 }],
        },
        'u1',
      ),
    ).rejects.toThrow(/copia del DNI de quien recoge/);
  });

  it('consulta verificación pública por código TER-XXXXXX devolviendo tercero y documentos', async () => {
    prismaMock.$queryRaw.mockResolvedValueOnce([
      {
        id: 50,
        codigo: 'DST-000050',
        numero_padron: '0050',
        cip: '412452',
        dni: '45123456',
        nombre_completo: 'JUAN CARLOS QUISPE MAMANI',
        capitulo: 'INGENIERIA CIVIL',
        condicion_colegiado: 'ORDINARIO',
        fecha_entrega: new Date('2026-12-12T15:00:00Z'),
        estado: 'ENTREGADO',
        tipo_entrega: 'TERCERO',
        codigo_verificacion_tercero: 'TER-ABC123',
        tercero_dni: '70123456',
        tercero_nombre_completo: 'MARIA LOPEZ QUISPE',
        tercero_celular: '984999888',
        tercero_parentesco: 'Cónyuge',
        tiene_carta_poder: 1,
        tiene_dni_colegiado: 1,
        tiene_dni_tercero: 1,
        carta_poder_nombre: 'carta.pdf',
        dni_colegiado_nombre: 'dni-col.jpg',
        dni_tercero_nombre: 'dni-ter.jpg',
        local_nombre: 'Sede Central Cusco',
        entregado_por_nombre: 'Admin CIP',
        items_json: JSON.stringify([{ nombreItem: 'Medalla', cantidad: 1, codigoReferencia: null }]),
      },
    ]);

    const pub = await service.consultarVerificacionPublicaPorCodigo('ter-abc123');
    expect(pub.encontrado).toBe(true);
    expect(pub.tipoEntrega).toBe('TERCERO');
    expect(pub.tercero?.nombreCompleto).toBe('MARIA LOPEZ QUISPE');
    expect(pub.documentos.cartaPoder).toBe(true);
    expect(pub.documentos.dniColegiado).toBe(true);
    expect(pub.documentos.dniTercero).toBe(true);
  });

  it('verifica el código OTP de autorización a tercero y rechaza OTP incorrecto', async () => {
    const crypto = require('crypto');
    const otpReal = '482910';
    const otpHash = crypto.createHash('sha256').update(otpReal).digest('hex');

    prismaMock.$queryRaw.mockResolvedValueOnce([
      {
        id: 88,
        estado: 'PENDIENTE',
        expires_at: new Date(Date.now() + 600_000),
        intentos: 0,
        codigo_otp_hash: otpHash,
        codigo_verificacion: 'TER-ABC123',
        tercero_dni: '70123456',
        tercero_nombre_completo: 'MARIA LOPEZ QUISPE',
      },
    ]);

    await expect(
      service.verificarCodigoAutorizacionTercero({ autorizacionId: 88, codigoOtp: '000000' }, 'u1'),
    ).rejects.toThrow(/código de autorización ingresado es incorrecto/i);

    prismaMock.$queryRaw.mockResolvedValueOnce([
      {
        id: 88,
        estado: 'PENDIENTE',
        expires_at: new Date(Date.now() + 600_000),
        intentos: 1,
        codigo_otp_hash: otpHash,
        codigo_verificacion: 'TER-ABC123',
        tercero_dni: '70123456',
        tercero_nombre_completo: 'MARIA LOPEZ QUISPE',
      },
    ]);

    const ok = await service.verificarCodigoAutorizacionTercero(
      { autorizacionId: 88, codigoOtp: otpReal },
      'u1',
    );
    expect(ok.verificado).toBe(true);
    expect(ok.codigoVerificacion).toBe('TER-ABC123');
    expect(ok.terceroDni).toBe('70123456');
  });

  it('registra entrega exitosa a tercero con Carta Poder, DNI colegiado y DNI tercero y marca autorización USADO', async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([
        {
          id: 10,
          campana_id: 1,
          colegiado_id: '1234',
          dni: '45123456',
          cip: '412452',
          nombre_completo: 'JUAN CARLOS QUISPE MAMANI',
          capitulo: 'INGENIERIA CIVIL',
          email_registrado: 'jquispe@cipcusco.org.pe',
          celular_registrado: '984123456',
          tipo_asociado: 'ORDINARIO',
          estado_validacion: 'ELEGIBLE',
          elegible: true,
        },
      ])
      .mockResolvedValueOnce([{ nombre_completo: 'Admin CIP', rol: 'ADMINISTRADOR', local_id: null }])
      .mockResolvedValueOnce([]) // dup entrega
      .mockResolvedValueOnce([]) // dup padron
      .mockResolvedValueOnce([
        {
          id: 2,
          codigo: 'PRD-002',
          nombre: 'PIN CIP',
          activo: true,
          usa_stock: false,
          unidad_base_id: 1,
          unidad_abrev: 'UND',
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 88,
          validacion_id: 10,
          estado: 'VERIFICADO',
          expires_at: new Date(Date.now() + 600_000),
          codigo_verificacion: 'TER-ABC123',
          tercero_dni: '70123456',
          tercero_nombre_completo: 'MARIA LOPEZ QUISPE',
          tercero_celular: '984999888',
          tercero_parentesco: 'Cónyuge',
        },
      ]);

    let autMarcadaUsada = false;
    prismaMock.$transaction.mockImplementation(async (cb: any) => {
      const tx = {
        $queryRaw: jest
          .fn()
          .mockResolvedValueOnce([{ next_num: 55 }])
          .mockResolvedValueOnce([{ id: 55, codigo: 'DST-000055', fecha_entrega: new Date() }]),
        $executeRaw: jest.fn().mockImplementation(async (q: any) => {
          const text = Array.isArray(q?.strings) ? q.strings.join('') : String(q || '');
          if (text.includes('distintivo_autorizaciones_tercero') && text.includes('USADO')) {
            autMarcadaUsada = true;
          }
          return 1;
        }),
      };
      return cb(tx);
    });

    // Notificación WA post-entrega y obtenerEntregaPorId
    prismaMock.$queryRaw
      .mockResolvedValueOnce([{ id: 201 }])
      .mockResolvedValueOnce([
        {
          id: 55,
          codigo: 'DST-000055',
          campana_id: 1,
          validacion_id: 10,
          firma_remota_id: null,
          colegiado_id: '1234',
          dni: '45123456',
          cip: '412452',
          nombre_completo: 'JUAN CARLOS QUISPE MAMANI',
          capitulo: 'INGENIERIA CIVIL',
          email_colegiado: 'jquispe@cipcusco.org.pe',
          celular_colegiado: '984123456',
          condicion_colegiado: 'ORDINARIO',
          estado_validacion: 'ELEGIBLE',
          fecha_entrega: new Date(),
          estado: 'ENTREGADO',
          observaciones: null,
          motivo_anulacion: null,
          entregado_por: 'u1',
          entregado_por_nombre: 'Admin CIP',
          huella_png_base64: '',
          huella_sha256: null,
          huella_calidad: null,
          huella_nfiq: null,
          huella_dispositivo: null,
          huella_capturada_at: null,
          firma_base64: null,
          firma_sha256: null,
          firmado_at: null,
          firmado_ip: null,
          items_json: '[]',
          notificaciones_json: '[]',
        },
      ]);

    const res = await service.registrarEntrega(
      {
        numeroVale: 'V-0055',
        numeroPadron: '0055',
        validacionId: 10,
        tipoEntrega: 'TERCERO',
        autorizacionTerceroId: 88,
        cartaPoderBase64: `data:image/png;base64,${TINY_PNG_BASE64}`,
        cartaPoderNombre: 'carta-poder.png',
        dniColegiadoBase64: `data:image/png;base64,${TINY_PNG_BASE64}`,
        dniColegiadoNombre: 'dni-colegiado.png',
        dniTerceroBase64: `data:image/png;base64,${TINY_PNG_BASE64}`,
        dniTerceroNombre: 'dni-tercero.png',
        productos: [{ productoId: 2, cantidad: 1 }],
      },
      'u1',
    );

    expect(res.codigo).toBe('DST-000055');
    expect(autMarcadaUsada).toBe(true);
  });

  it('decodifica documentos de Carta Poder y DNIs para plataforma pública y reporte interno', async () => {
    prismaMock.$queryRaw.mockResolvedValueOnce([
      {
        carta_poder_base64: `data:image/png;base64,${TINY_PNG_BASE64}`,
        carta_poder_mime: 'image/png',
        carta_poder_nombre: 'carta.png',
        dni_colegiado_base64: `data:image/png;base64,${TINY_PNG_BASE64}`,
        dni_colegiado_mime: 'image/png',
        dni_colegiado_nombre: 'dni-col.png',
        dni_tercero_base64: `data:image/png;base64,${TINY_PNG_BASE64}`,
        dni_tercero_mime: 'image/png',
        dni_tercero_nombre: 'dni-ter.png',
      },
    ]);

    const docPub = await service.obtenerDocumentoTerceroPublico('TER-ABC123', 'carta-poder');
    expect(docPub.mimeType).toBe('image/png');
    expect(docPub.fileName).toBe('carta.png');
    expect(docPub.buffer.length).toBeGreaterThan(10);
  });

  it('incluye entrega a tercero con Carta Poder en reportes CSV, Excel y PDF', async () => {
    const mockTerceroRow = {
      id: 55,
      codigo: 'DST-000055',
      numero_padron: '0055',
      colegiado_id: '1234',
      dni: '45123456',
      cip: '412452',
      nombre_completo: 'JUAN CARLOS QUISPE MAMANI',
      capitulo: 'INGENIERIA CIVIL',
      email_colegiado: 'jquispe@cipcusco.org.pe',
      celular_colegiado: '984123456',
      condicion_colegiado: 'ORDINARIO',
      estado_validacion: 'ELEGIBLE',
      fecha_entrega: new Date('2026-12-12T15:00:00Z'),
      estado: 'ENTREGADO',
      tipo_entrega: 'TERCERO',
      codigo_verificacion_tercero: 'TER-ABC123',
      tercero_dni: '70123456',
      tercero_nombre_completo: 'MARIA LOPEZ QUISPE',
      tercero_celular: '984999888',
      tercero_parentesco: 'Cónyuge',
      tiene_carta_poder: 1,
      tiene_dni_colegiado: 1,
      tiene_dni_tercero: 1,
      carta_poder_nombre: 'carta.pdf',
      dni_colegiado_nombre: 'dni-col.jpg',
      dni_tercero_nombre: 'dni-ter.jpg',
      observaciones: null,
      motivo_anulacion: null,
      entregado_por: '1',
      entregado_por_nombre: 'Admin CIP',
      local_id: 1,
      local_codigo: 'CUSCO',
      local_nombre: 'Sede Central Cusco',
      almacen_nombre: 'Almacén Central',
      huella_registrada: 0,
      huella_png_base64: '',
      huella_calidad: null,
      huella_dispositivo: null,
      firma_registrada: 0,
      firma_base64: '',
      firmado_at: null,
      items_json: JSON.stringify([{ tipoItem: 'PRODUCTO', nombreItem: 'Medalla CIP', entregado: true, cantidad: 1, codigoReferencia: null }]),
      email_notif_id: null,
      email_estado: 'ENVIADO',
      email_intentos: 1,
      email_enviado_at: null,
      email_error: null,
      wa_notif_id: null,
      wa_estado: 'PENDIENTE',
      wa_intentos: 0,
      wa_enviado_at: null,
      wa_url: null,
      total_registros: 1,
      total_entregados: 1,
      total_anulados: 0,
      total_ordinarios: 1,
      total_vitalicios: 0,
      total_email_enviados: 1,
      total_wa_enviados: 0,
    };

    prismaMock.$queryRaw.mockResolvedValueOnce([mockTerceroRow]);
    const csv = await reporteService.exportarCsv({ tipoEntrega: 'TERCERO' });
    const csvText = csv.toString('utf8');
    expect(csvText).toContain('TERCERO (CARTA PODER)');
    expect(csvText).toContain('TER-ABC123');
    expect(csvText).toContain('MARIA LOPEZ QUISPE');
    expect(csvText).toContain('Carta Poder + DNI Colegiado + DNI Tercero');

    prismaMock.$queryRaw.mockResolvedValueOnce([mockTerceroRow]);
    const xlsx = await reporteService.exportarExcel({ tipoEntrega: 'TERCERO' });
    expect(xlsx.slice(0, 2).toString('utf8')).toBe('PK');

    prismaMock.$queryRaw.mockResolvedValueOnce([mockTerceroRow]);
    const pdf = await reporteService.exportarPdf({ tipoEntrega: 'TERCERO' });
    expect(pdf.slice(0, 5).toString('utf8')).toBe('%PDF-');
  });

  it('permite subir los 3 documentos desde el enlace público y sincronizar estado para el operador', async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([
        {
          id: 88,
          codigo_verificacion: 'TER-ABC123',
          estado: 'PENDIENTE',
          expires_at: new Date(Date.now() + 600_000),
        },
      ])
      .mockResolvedValueOnce([]) // sin entrega registrada aún
      .mockResolvedValueOnce([
        {
          id: 88,
          codigo_verificacion: 'TER-ABC123',
          estado: 'PENDIENTE',
          expires_at: new Date(Date.now() + 600_000),
          tercero_dni: '70123456',
          tercero_nombre_completo: 'MARIA LOPEZ QUISPE',
          tiene_carta_poder: 1,
          carta_poder_nombre: 'carta.png',
          tiene_dni_colegiado: 1,
          dni_colegiado_nombre: 'dni-col.png',
          tiene_dni_tercero: 1,
          dni_tercero_nombre: 'dni-ter.png',
        },
      ]);

    const res = await service.subirDocumentosTerceroPublico('TER-ABC123', {
      cartaPoderBase64: `data:image/png;base64,${TINY_PNG_BASE64}`,
      cartaPoderNombre: 'carta.png',
      dniColegiadoBase64: `data:image/png;base64,${TINY_PNG_BASE64}`,
      dniColegiadoNombre: 'dni-col.png',
      dniTerceroBase64: `data:image/png;base64,${TINY_PNG_BASE64}`,
      dniTerceroNombre: 'dni-ter.png',
    });

    expect(res.documentos.cartaPoder).toBe(true);
    expect(res.documentos.dniColegiado).toBe(true);
    expect(res.documentos.dniTercero).toBe(true);
    expect(res.documentos.cartaPoderNombre).toBe('carta.png');

    // Bloquea edición si ya existe entrega física registrada
    prismaMock.$queryRaw
      .mockResolvedValueOnce([
        {
          id: 88,
          campana_id: 1,
          colegiado_id: '1234',
          codigo_verificacion: 'TER-ABC123',
          estado: 'PENDIENTE',
          expires_at: new Date(Date.now() + 600_000),
        },
      ])
      .mockResolvedValueOnce([{ codigo: 'DST-000010' }]);

    await expect(
      service.subirDocumentosTerceroPublico('TER-ABC123', {
        cartaPoderBase64: `data:image/png;base64,${TINY_PNG_BASE64}`,
      }),
    ).rejects.toThrow(/ya fue entregado/);
  });

  it('agrega alerta informativa CAMBIO_SEDE_2026 sin bloquear cuando cObservacion registra cambio de sede/circunscripción en 2026', async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([campanaRow])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(mockCombosRegla)
      .mockResolvedValueOnce([{ id: 501 }]);

    legacyMock.runReadOnlyQuery
      .mockResolvedValueOnce([{ nMonto: 22.0 }])
      .mockResolvedValueOnce([
        {
          ...baseColegiado,
          OBSERVACION_PADRON: 'Cambio de circunscripción territorial de Callao a Cusco - 26/11/2026',
        },
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    const res2026 = await service.buscarYValidarColegiado({ termino: '412452' }, '1');
    expect(res2026.elegible).toBe(true);
    const alerta2026 = res2026.alertas.find((a) => a.codigo === 'CAMBIO_SEDE_2026');
    expect(alerta2026).toBeDefined();
    expect(alerta2026?.severidad).toBe('INFO');
    expect(alerta2026?.datos?.fechasDetectadas).toContain('26/11/2026');

    prismaMock.$queryRaw
      .mockResolvedValueOnce([campanaRow])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(mockCombosRegla)
      .mockResolvedValueOnce([{ id: 502 }]);

    legacyMock.runReadOnlyQuery
      .mockResolvedValueOnce([{ nMonto: 22.0 }])
      .mockResolvedValueOnce([
        {
          ...baseColegiado,
          OBSERVACION_PADRON: 'Cambio de circunscripción territorial de Puno a Cusco - 30/01/2024',
        },
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    const res2024 = await service.buscarYValidarColegiado({ termino: '412452' }, '1');
    expect(res2024.elegible).toBe(true);
    expect(res2024.alertas.find((a) => a.codigo === 'CAMBIO_SEDE_2026')).toBeUndefined();
  });

  it('distingue TRANSFERIDO_A_CUSCO (asignado a nuestro colegio) vs TRANSFERIDO saliente y verifica pago anual (S/ 4,000) de TEMPORAL', async () => {
    // 1. Transferido HACIA Cusco (estado Normal '1', destino '07'/CUSCO) -> elegible + alerta TRANSFERIDO_A_CUSCO
    prismaMock.$queryRaw
      .mockResolvedValueOnce([campanaRow])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(mockCombosRegla)
      .mockResolvedValueOnce([{ id: 601 }]);

    legacyMock.runReadOnlyQuery
      .mockResolvedValueOnce([{ nMonto: 22.0 }])
      .mockResolvedValueOnce([baseColegiado])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          nIdTransferencia: 4461,
          cCodUbigeoDepartOrigen: '24',
          DEPART_ORIGEN: 'CALLAO',
          cCodUbigeoDepartDestino: '07',
          DEPART_DESTINO: 'CUSCO',
          cNroExpedienteSolicitudTransferencia: '0064-SCS-2026-000047',
          dFechaSolicitudTransferencia: new Date('2026-11-23'),
          dFechaRegistroTransferencia: new Date('2026-11-26'),
        },
      ]);

    const resTrfCusco = await service.buscarYValidarColegiado({ termino: '412452' }, '1');
    expect(resTrfCusco.elegible).toBe(true);
    const alTrfCusco = resTrfCusco.alertas.find((a) => a.codigo === 'TRANSFERIDO_A_CUSCO');
    expect(alTrfCusco).toBeDefined();
    expect(alTrfCusco?.datos?.asignadoACusco).toBe(true);
    expect(alTrfCusco?.datos?.fechaSolicitud).toBe('2026-11-23');

    // 2. TEMPORAL sin pago vigente -> BLOQUEO (ya no está en el colegio)
    prismaMock.$queryRaw
      .mockResolvedValueOnce([campanaRow])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(mockCombosRegla)
      .mockResolvedValueOnce([{ id: 602 }]);

    legacyMock.runReadOnlyQuery
      .mockResolvedValueOnce([{ nMonto: 22.0 }])
      .mockResolvedValueOnce([
        {
          ...baseColegiado,
          ESTADO_COLEGIADO_COD: '2',
          ESTADO_COLEGIADO: 'Temporal',
          HABILITADO: 0,
          FECHA_ULTIMO_PAGO: new Date('2026-05-01'),
          FECHA_HABILITADO: new Date('2026-08-31'),
        },
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    const resTempSinPago = await service.buscarYValidarColegiado({ termino: '412452' }, '1');
    expect(resTempSinPago.elegible).toBe(false);
    expect(resTempSinPago.condicionDetectada).toBe('TEMPORAL');
    const alTempSinPago = resTempSinPago.alertas.find((a) => a.codigo === 'TEMPORAL');
    expect(alTempSinPago?.severidad).toBe('BLOQUEO');
    expect(alTempSinPago?.datos?.pagoVigente).toBe(false);
    expect(alTempSinPago?.datos?.cuotaAnualRef).toBe(4000);

    // 3. TEMPORAL con pago anual vigente -> alerta TEMPORAL_PAGO_VIGENTE para elección
    prismaMock.$queryRaw
      .mockResolvedValueOnce([campanaRow])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(mockCombosRegla)
      .mockResolvedValueOnce([{ id: 603 }]);

    legacyMock.runReadOnlyQuery
      .mockResolvedValueOnce([{ nMonto: 22.0 }])
      .mockResolvedValueOnce([
        {
          ...baseColegiado,
          ESTADO_COLEGIADO_COD: '2',
          ESTADO_COLEGIADO: 'Temporal',
          HABILITADO: 1,
          FECHA_ULTIMO_PAGO: new Date('2026-01-13'),
          FECHA_HABILITADO: new Date('2027-01-13'),
        },
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    const resTempConPago = await service.buscarYValidarColegiado({ termino: '412452' }, '1');
    expect(resTempConPago.elegible).toBe(true);
    const alTempConPago = resTempConPago.alertas.find((a) => a.codigo === 'TEMPORAL_PAGO_VIGENTE');
    expect(alTempConPago?.severidad).toBe('INFO');
    expect(alTempConPago?.datos?.pagoVigente).toBe(true);
    expect(alTempConPago?.datos?.cuotaAnualRef).toBe(4000);
  });

  it('bloquea con MULTA_PENDIENTE cuando el colegiado registra multas sin pagar en TCalendarioPagos', async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([campanaRow])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(mockCombosRegla)
      .mockResolvedValueOnce([{ id: 604 }]);

    legacyMock.runReadOnlyQuery
      .mockResolvedValueOnce([{ nMonto: 22.0 }])
      .mockResolvedValueOnce([baseColegiado])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { nIdCalendario: 2426189, descripcion: 'Carga masiva multa', monto: 80 },
      ]);

    const res = await service.buscarYValidarColegiado({ termino: '412452' }, '1');
    expect(res.elegible).toBe(false);
    expect(res.condicionDetectada).toBe('MULTA_PENDIENTE');
    expect(res.montoAdeudado).toBe(80);
    expect(res.derivarACaja).toBe(true);
    expect(res.alertas.find((a) => a.codigo === 'MULTA_PENDIENTE')).toBeDefined();
  });

  it('valida disponibilidad de N° de Vale y rechaza vales ya entregados', async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([campanaRow])
      .mockResolvedValueOnce([{ codigo: 'DST-000010', cip: '153403', nombre_completo: 'CYNTIA QUILLE' }])
      .mockResolvedValueOnce([campanaRow])
      .mockResolvedValueOnce([]);

    const ocupado = await service.validarNumeroValeDisponible('V-0010');
    expect(ocupado.disponible).toBe(false);
    expect(ocupado.mensaje).toContain('V-0010');

    const libre = await service.validarNumeroValeDisponible('V-0099');
    expect(libre.disponible).toBe(true);
    expect(libre.numeroVale).toBe('V-0099');
  });

  it('exige N° de Vale para registrar cualquier entrega (incluso Ordinario sin N° de Padrón)', async () => {
    await expect(
      service.registrarEntrega(
        {
          numeroVale: '',
          validacionId: 10,
          huellaPngBase64: `data:image/png;base64,${TINY_PNG_BASE64}`,
          productos: [{ productoId: 2, cantidad: 1 }],
        } as any,
        'u1',
      ),
    ).rejects.toThrow('El N° de Vale es obligatorio para registrar la entrega.');
  });

  it('habilita y deshabilita regularizarTerceroActivo por sede en Configuraciones', async () => {
    // 1. Habilitar
    prismaMock.$queryRaw.mockResolvedValueOnce([
      {
        id: 1,
        codigo: 'LOC-01',
        nombre: 'Sede Central',
        huelleroActivo: 1,
        firmaActiva: 1,
        padronActivo: 0,
        ticketsAutoActivo: 0,
        regularizarTerceroActivo: 0,
      },
    ]);
    const hab = await service.actualizarConfiguracionSede(
      1,
      { regularizarTerceroActivo: true },
      '1',
    );
    expect(hab.regularizarTerceroActivo).toBe(true);
    expect(auditMock.log).toHaveBeenCalledWith(
      expect.objectContaining({
        entity: 'local_config_huellero',
        changes: expect.objectContaining({
          anterior: expect.objectContaining({ regularizarTerceroActivo: false }),
          nuevo: expect.objectContaining({ regularizarTerceroActivo: true }),
        }),
      }),
    );

    // 2. Deshabilitar
    prismaMock.$queryRaw.mockResolvedValueOnce([
      {
        id: 1,
        codigo: 'LOC-01',
        nombre: 'Sede Central',
        huelleroActivo: 1,
        firmaActiva: 1,
        padronActivo: 0,
        ticketsAutoActivo: 0,
        regularizarTerceroActivo: 1,
      },
    ]);
    const des = await service.actualizarConfiguracionSede(
      1,
      { regularizarTerceroActivo: false },
      '1',
    );
    expect(des.regularizarTerceroActivo).toBe(false);
    expect(auditMock.log).toHaveBeenCalledWith(
      expect.objectContaining({
        changes: expect.objectContaining({
          anterior: expect.objectContaining({ regularizarTerceroActivo: true }),
          nuevo: expect.objectContaining({ regularizarTerceroActivo: false }),
        }),
      }),
    );
  });

  it('permite al operador cambiar TITULAR <-> TERCERO solo cuando regularizar_tercero_activo está habilitado y lo bloquea al deshabilitar', async () => {
    const entregaTitularRow = {
      id: 90,
      codigo: 'DST-000090',
      numero_vale: '000090',
      numero_padron: null,
      campana_id: 1,
      validacion_id: 10,
      firma_remota_id: null,
      colegiado_id: '1234',
      dni: '45123456',
      cip: '412452',
      nombre_completo: 'JUAN CARLOS QUISPE MAMANI',
      capitulo: 'INGENIERIA CIVIL',
      email_colegiado: 'jquispe@cipcusco.org.pe',
      celular_colegiado: '984123456',
      condicion_colegiado: 'ORDINARIO',
      estado_validacion: 'ELEGIBLE',
      fecha_entrega: new Date(),
      estado: 'ENTREGADO',
      observaciones: '',
      tipo_entrega: 'TITULAR',
      regularizacion_tercero_habilitada: 0,
      entregado_por: '15',
      entregado_por_nombre: 'Operador 1',
      local_nombre: 'Sede Central',
      almacen_nombre: 'Almacén Central',
      desconto_stock: false,
      combo_id: null,
      combo_cantidad: null,
      huella_png_base64: TINY_PNG_BASE64,
      huella_calidad: 80,
      huella_dispositivo: 'SecuGen',
    };

    const docBase64 = `data:image/png;base64,${TINY_PNG_BASE64}`;
    const dtoReg = {
      terceroDni: '70001122',
      terceroNombreCompleto: 'MARIA LOPEZ',
      terceroParentesco: 'Cónyuge',
      cartaPoderBase64: docBase64,
      dniColegiadoBase64: docBase64,
      dniTerceroBase64: docBase64,
    };

    // A. Sede deshabilitada (0) -> Operador bloqueado al intentar TITULAR -> TERCERO
    prismaMock.$queryRaw
      .mockResolvedValueOnce([entregaTitularRow]) // obtenerEntregaDetalle
      .mockResolvedValueOnce([{ id: 15, rol: 'OPERADOR_1' }]) // rol operador
      .mockResolvedValueOnce([{ regularizarTerceroActivo: 0 }]); // sede deshabilitada

    await expect(service.regularizarEntregaTercero(90, dtoReg, '15')).rejects.toBeInstanceOf(
      ForbiddenException,
    );

    // B. Sede habilitada (1) -> Operador puede regularizar TITULAR -> TERCERO
    prismaMock.$queryRaw
      .mockResolvedValueOnce([entregaTitularRow])
      .mockResolvedValueOnce([{ id: 15, rol: 'OPERADOR_1' }])
      .mockResolvedValueOnce([{ regularizarTerceroActivo: 1 }])
      .mockResolvedValueOnce([{ ...entregaTitularRow, tipo_entrega: 'TERCERO' }]);

    const regOk = await service.regularizarEntregaTercero(90, dtoReg, '15');
    expect(regOk.tipoEntrega).toBe('TERCERO');

    // C. Sede habilitada (1) -> Operador puede cambiar TERCERO -> TITULAR
    prismaMock.$queryRaw
      .mockResolvedValueOnce([{ ...entregaTitularRow, tipo_entrega: 'TERCERO' }])
      .mockResolvedValueOnce([{ id: 15, rol: 'OPERADOR_1' }])
      .mockResolvedValueOnce([{ regularizarTerceroActivo: 1 }])
      .mockResolvedValueOnce([entregaTitularRow]);

    const titOk = await service.cambiarEntregaATitular(90, '15');
    expect(titOk.tipoEntrega).toBe('TITULAR');

    // D. Sede deshabilitada nuevamente (0) -> Operador vuelve a estar bloqueado
    prismaMock.$queryRaw
      .mockResolvedValueOnce([{ ...entregaTitularRow, tipo_entrega: 'TERCERO' }])
      .mockResolvedValueOnce([{ id: 15, rol: 'OPERADOR_1' }])
      .mockResolvedValueOnce([{ regularizarTerceroActivo: 0 }]);

    await expect(service.cambiarEntregaATitular(90, '15')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});
